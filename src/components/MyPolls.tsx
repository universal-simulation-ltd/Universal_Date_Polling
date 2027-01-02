import { useCallback, useEffect, useId, useState, type ReactNode, type TouchEvent } from 'react'
import {
  SelectCheckbox, SelectionBar, SwipeGroup, SwipeRow, ValueChip, phoneConfirm, useHold, useLeaveSelection, useSelection,
  type ListSelection,
} from '@unisim/sdk'
import type { SupabaseClient } from '@supabase/supabase-js'
import { deletePolls, getPoll, listMyPolls } from '../lib/api'
import { forgetAdminToken, storedAdminTokens } from '../lib/adminLink'
import { adminLink, pollLink } from '../lib/appUrl'
import {
  confirmedLabel, deleteAllPrompt, deletePrompt, deleteSelectedPrompt, expiryLabel, isExpired,
  mergeMyPolls, pollSummary, responsesLabel, splitMyPolls,
} from '../lib/myPolls'
import type { MyPoll, Poll } from '../lib/types'
import { phoneApp } from '../native/shell'
import { useDeferredDelete } from '../native/deferredDelete'
import { useT } from '../i18n'
import { useWhoIsHere } from '../hooks/useDeviceOwner'
import type { DeviceOwner } from '../lib/deviceOwner'

/** From this many active polls the panel folds itself away, and starts folded.
 *  Below it, the list is short enough to just sit there. The point is that this
 *  panel is ABOVE the create form: a host with a dozen live polls would
 *  otherwise have to scroll past all of them to make the next one, and the
 *  count in the header already says how many are waiting. */
const COLLAPSE_FROM = 3

/** The list plus, for each poll, WHICH signed-in client returned it — a delete
 *  has to go back through the session that owns the row, or RLS quietly removes
 *  nothing at all. */
interface Loaded {
  polls: MyPoll[]
  owners: Map<string, SupabaseClient>
}

/**
 * "Your polls" — the way back to a poll you already made, and the way to get
 * rid of one.
 *
 * A poll id is ten random characters, so before this the only route back to one
 * was the link the host copied at the time: close the tab and the poll was
 * effectively gone, even signed in as its host. This lists them.
 *
 * Two clients, not one, and that is not belt-and-braces. A host can hold BOTH a
 * Universal ID (suite SSO) session and this app's own email-code session at
 * once, they are different `auth.uid()`s, and polls created under each are all
 * equally "yours" — `PollPage` already has to reason about the same pair to
 * decide who the host is. Pass whichever are signed in; nulls are skipped.
 *
 * Renders NOTHING at all when there is nothing to say (still loading, or no
 * polls) — an empty "you have no polls" card on the create page would be a
 * permanent fixture for the many hosts who make exactly one poll and share it.
 */
export default function MyPolls({ pollBase, suiteClient, otpClient, onDeleted, onRunAgain }: {
  pollBase: string
  suiteClient: SupabaseClient | null
  otpClient: SupabaseClient | null
  /** Called after anything is actually deleted. The create page uses it to
   *  re-read the free allowance: a deleted poll frees its place immediately,
   *  and the "used all of your free active polls" banner above the Create
   *  button would otherwise still be showing. */
  onDeleted?: () => void
  /** "Run again" on a poll that has been settled or has expired: fill the form
   *  below from it. Absent while the form is editing a live poll. */
  onRunAgain?: (poll: Poll) => void
}) {
  const t = useT()
  const [data, setData] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  // Only consulted when the list is long enough to be collapsible (see
  // COLLAPSE_FROM) — a short list is always open.
  const [open, setOpen] = useState(false)
  const [showExpired, setShowExpired] = useState(false)
  const listId = useId()
  const expiredId = useId()
  const [copiedId, setCopiedId] = useState<string | null>(null)
  // Which row (or the expired batch) is asking "are you sure?", and what is
  // mid-delete. Two-step in the page rather than `window.confirm`, which reads
  // as a browser error and cannot be styled.
  const [confirmId, setConfirmId] = useState<string | null>(null)
  // Whether the expired batch is asking. Several live polls at once go through
  // the tick boxes and the selection bar instead (Select all, Delete selected),
  // which asks its own question.
  const [confirmBatch, setConfirmBatch] = useState<'expired' | null>(null)
  const [busyIds, setBusyIds] = useState<string[]>([])
  const [deleteError, setDeleteError] = useState<string | null>(null)
  // Bumped by Retry; the effect keys off it so a retry is one state change
  // rather than a second copy of the fetch.
  const [attempt, setAttempt] = useState(0)
  // Polls whose private admin link this device still holds but that this
  // session no longer hosts (signed out of the suite, which clears the guest
  // session too). They open with the admin link, which hands the poll back.
  // Each account has links of its own (lib/adminLink.ts), so the list says whose
  // it is and is not shown to anybody else. One read before it was known who is
  // here holds only everybody's.
  const who = useWhoIsHere()
  const [held, setDevice] = useState<{ who: DeviceOwner; rows: { poll: Poll; token: string }[] }>({ who: undefined, rows: [] })
  const device = held.who === undefined || held.who === who ? held.rows : []
  const [copiedAdminId, setCopiedAdminId] = useState<string | null>(null)

  const load = useCallback(async () => {
    const clients = [suiteClient, otpClient].filter((c): c is SupabaseClient => !!c)
    if (clients.length === 0) return { entries: [] as { client: SupabaseClient; polls: MyPoll[] }[], ok: true }
    const results = await Promise.allSettled(clients.map((c) => listMyPolls(c)))
    // One session failing must not blank out the other's polls: a host with a
    // suite session AND a stale email-code session is exactly who this panel is
    // for, and the stale one is the likelier to error.
    const entries = results.flatMap((r, i) =>
      r.status === 'fulfilled' ? [{ client: clients[i], polls: r.value }] : [])
    return { entries, ok: entries.length === results.length }
  }, [suiteClient, otpClient])

  useEffect(() => {
    let live = true
    setFailed(false)
    load()
      .then(({ entries, ok }) => {
        if (!live) return
        const owners = new Map<string, SupabaseClient>()
        for (const e of entries) {
          for (const p of e.polls) if (!owners.has(p.id)) owners.set(p.id, e.client)
        }
        setData({ polls: mergeMyPolls(...entries.map((e) => e.polls)), owners })
        if (!ok) setFailed(true)
      })
      .catch(() => { if (live) { setData({ polls: [], owners: new Map() }); setFailed(true) } })
    return () => { live = false }
  }, [load, attempt])

  // Once the sessions' own list is known, whatever this device holds an admin
  // link for and the list lacks is looked up by id (public) and shown below it.
  // A poll that no longer exists is forgotten. Skipped while a session's list
  // failed: "not listed" would then mean nothing.
  useEffect(() => {
    if (!data || failed) { if (!data) setDevice({ who, rows: [] }); return }
    const listed = new Set(data.polls.map((p) => p.id))
    const kept = storedAdminTokens(undefined, who).filter((s) => !listed.has(s.id))
    // The newest of each: one list must not push the other's off.
    const missing = [...kept.filter((s) => !s.own).slice(-20), ...kept.filter((s) => s.own).slice(-20)]
    if (missing.length === 0) { setDevice({ who, rows: [] }); return }
    let live = true
    Promise.all(missing.map(async ({ id, token }) => {
      try {
        const poll = await getPoll(id)
        if (!poll) { forgetAdminToken(id, undefined, who); return null }
        return { poll, token }
      } catch { return null }
    })).then((rows) => {
      if (!live) return
      setDevice({ who, rows: rows.filter((r): r is { poll: Poll; token: string } => !!r)
        .sort((a, b) => Date.parse(b.poll.created_at) - Date.parse(a.poll.created_at)) })
    })
    return () => { live = false }
  }, [data, failed, who])

  async function copyAdmin(poll: Poll, token: string) {
    try {
      await navigator.clipboard.writeText(adminLink(pollBase, poll.id, token))
      setCopiedAdminId(poll.id)
      setTimeout(() => setCopiedAdminId((id) => (id === poll.id ? null : id)), 1800)
    } catch {
      /* clipboard blocked — Open still carries the link */
    }
  }

  function forget(id: string) {
    forgetAdminToken(id)
    setDevice((d) => ({ ...d, rows: d.rows.filter((r) => r.poll.id !== id) }))
  }

  async function copy(poll: MyPoll) {
    try {
      await navigator.clipboard.writeText(pollLink(pollBase, poll.id))
      setCopiedId(poll.id)
      setTimeout(() => setCopiedId((id) => (id === poll.id ? null : id)), 1800)
    } catch {
      /* clipboard blocked — the poll link is still one tap away via Open */
    }
  }

  /** Delete one poll or a whole batch, each through the session that owns it.
   *  Rows are struck off only when the server says they actually went: RLS
   *  filters rather than raises, so "deleted nothing" is not an error, and
   *  removing them optimistically would hide a poll that is still there. */
  async function remove(ids: string[]) {
    if (!data || ids.length === 0) return
    setDeleteError(null)
    setBusyIds(ids)

    const groups = new Map<SupabaseClient, string[]>()
    for (const id of ids) {
      const client = data.owners.get(id)
      if (!client) continue
      groups.set(client, [...(groups.get(client) ?? []), id])
    }
    const settled = await Promise.allSettled(
      [...groups].map(([client, group]) => deletePolls(client, group)),
    )
    const gone = new Set(settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])))

    if (gone.size > 0) {
      for (const id of gone) forgetAdminToken(id, undefined, who)
      setData((d) => (d ? { polls: d.polls.filter((p) => !gone.has(p.id)), owners: d.owners } : d))
      onDeleted?.()
    }
    if (gone.size < ids.length) {
      setDeleteError(ids.length === 1
        ? t('mypolls.delete_failed_one')
        : t('mypolls.delete_failed_some', { failed: t.num(ids.length - gone.size), total: t.num(ids.length) }))
    }
    setBusyIds([])
    setConfirmId(null)
    setConfirmBatch(null)
  }

  // The phone app's swipes (BRANDING.md ▸ "A deletable row swipes"): swipe
  // LEFT to delete, with Undo — the poll leaves the list at once and is
  // deleted six seconds later unless Undo brings it back (useDeferredDelete);
  // swipe RIGHT, or hold a row, to select it into the bar below. The website
  // keeps its Delete link and tick boxes.
  const phone = phoneApp()
  const pending = useDeferredDelete<MyPoll>((p) => remove([p.id]))
  const { active, expired } = splitMyPolls((data?.polls ?? []).filter((p) => p.id !== pending.item?.id))
  const collapsible = active.length >= COLLAPSE_FROM
  const expanded = !collapsible || open

  // Tick boxes cover exactly the rows on screen: the live list while it is
  // open, plus the expired ones while they are shown. Folding a list away
  // drops its rows out of the selection, so Delete selected can never take a
  // poll the host cannot currently see.
  const sel = useSelection(expanded
    ? [...active, ...(showExpired ? expired : [])].map((p) => p.id)
    : [])
  // Selection mode on the phone is "something is ticked": a hold ticks the
  // row; Clear, Android's back or a swipe in from the left edge leaves.
  const selecting = phone && sel.count > 0
  const holdStart = useHold((id) => sel.setMany([id], true))
  useLeaveSelection(selecting, sel.clear, { enabled: phone })

  // Nothing loaded yet, and nothing to report: stay out of the way entirely.
  if (!data) return null

  if (data.polls.length === 0 && device.length === 0) {
    // A failure and a genuinely empty account look identical from here, so the
    // failure is the only one worth a card — otherwise a host whose polls did
    // not load is quietly told they have none.
    if (!failed) return null
    return (
      <div className="mb-4 rounded-2xl bg-white dark:bg-slate-900 shadow-sm ring-1 ring-slate-200 dark:ring-slate-800 px-5 py-4 text-sm text-slate-600 dark:text-slate-300">
        {t.rich('mypolls.load_failed', {
          retry: (
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="font-medium text-orange-700 dark:text-orange-400 underline underline-offset-2 hover:text-orange-800 dark:hover:text-orange-300"
            >
              {t('common.retry')}
            </button>
          ),
        })}
      </div>
    )
  }

  const rowProps = (p: MyPoll) => ({
    poll: p,
    pollBase,
    selected: sel.has(p.id),
    onToggleSelect: () => sel.toggle(p.id),
    copied: copiedId === p.id,
    confirming: confirmId === p.id,
    busy: busyIds.includes(p.id),
    onCopy: () => copy(p),
    onAskDelete: () => { setDeleteError(null); setConfirmBatch(null); setConfirmId(p.id) },
    onCancelDelete: () => setConfirmId(null),
    onDelete: () => remove([p.id]),
    onRunAgain: onRunAgain && (p.final_slot_id || isExpired(p)) ? () => onRunAgain(p) : undefined,
  })

  const row = (p: MyPoll) => (phone
    ? (
      <PhoneRow
        key={p.id}
        poll={p}
        sel={sel}
        selecting={selecting}
        onHoldStart={holdStart(p.id)}
        onDelete={() => { setDeleteError(null); setConfirmId(null); pending.remove(p) }}
      >
        <PollRow as="div" {...rowProps(p)} />
      </PhoneRow>
    )
    : <PollRow key={p.id} {...rowProps(p)} />)

  return (
    <section className="mb-4 rounded-2xl bg-white dark:bg-slate-900 shadow-sm ring-1 ring-slate-200 dark:ring-slate-800 p-5 sm:p-6 pop-in">
      {/* The heading is the toggle when there is a toggle, and a plain heading
          otherwise — rather than a chevron that does nothing on a two-poll
          list. Same chevron as the create form's "More options", so the two
          disclosures on this page behave alike. */}
      <Heading
        title={active.length > 0 ? t('mypolls.title_active') : t('mypolls.title')}
        count={active.length}
        collapsible={collapsible}
        open={expanded}
        onToggle={() => setOpen((o) => !o)}
        panelId={listId}
      />

      {active.length === 0 && expired.length > 0 && (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {expired.length === 1 ? t('mypolls.nothing_active_one_poll') : t('mypolls.nothing_active_polls')}
        </p>
      )}

      {/* Select several, then act — the same Delete as a row's (the poll goes
          for everyone, through the session that owns it), with a question
          that counts the responses and warns about taken bookings. */}
      <SelectionBar
        sel={sel}
        className="mt-2"
        onDelete={(ids) => remove(ids)}
        confirm={() => phoneConfirm({
          message: deleteSelectedPrompt(data.polls.filter((p) => sel.has(p.id))),
          confirmLabel: t('common.delete'),
          danger: true,
        })}
      />

      {expanded && (
        <ul id={listId} className="mt-3 space-y-2">
          <SwipeGroup>{active.map(row)}</SwipeGroup>
        </ul>
      )}

      {expanded && expired.length > 0 && (
        <div className="mt-3 border-t border-slate-100 dark:border-slate-800 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <button
              type="button"
              onClick={() => setShowExpired((s) => !s)}
              aria-expanded={showExpired}
              aria-controls={expiredId}
              className="text-sm font-medium text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 underline underline-offset-2"
            >
              {showExpired ? t.plural('mypolls.hide_expired', expired.length) : t.plural('mypolls.show_expired', expired.length)}
            </button>
            {/* Only offered while the list is open: a bulk delete of things the
                host cannot currently see is a button that destroys the unseen. */}
            {showExpired && confirmBatch !== 'expired' && (
              <button
                type="button"
                onClick={() => { setDeleteError(null); setConfirmId(null); setConfirmBatch('expired') }}
                className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 underline underline-offset-2"
              >
                {expired.length === 1 ? t('mypolls.delete_it') : t('mypolls.delete_all', { count: t.num(expired.length) })}
              </button>
            )}
          </div>

          {confirmBatch === 'expired' && (
            <ConfirmStrip
              question={deleteAllPrompt(expired.length)}
              confirmLabel={expired.length === 1 ? t('common.delete') : t('mypolls.delete_all', { count: t.num(expired.length) })}
              busy={busyIds.length > 0}
              onConfirm={() => remove(expired.map((p) => p.id))}
              onCancel={() => setConfirmBatch(null)}
            />
          )}

          {showExpired && (
            <ul id={expiredId} className="mt-3 space-y-2">
              <SwipeGroup>{expired.map(row)}</SwipeGroup>
            </ul>
          )}
        </div>
      )}

      {device.length > 0 && (
        <div className="mt-3 border-t border-slate-100 dark:border-slate-800 pt-3">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">{t('mypolls.on_device_title')}</h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{t('mypolls.on_device_note')}</p>
          <ul className="mt-2 space-y-2">
            {device.map(({ poll, token }) => (
              <li key={poll.id} className="u-box u-box--orbit u-box--row bg-white dark:bg-slate-900 px-3 py-3">
                <a
                  href={adminLink(pollBase, poll.id, token)}
                  className="font-semibold text-slate-900 dark:text-slate-100 hover:text-orange-700 dark:hover:text-orange-400 underline-offset-2 hover:underline"
                >
                  {poll.title}
                </a>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{pollSummary({ ...poll, response_count: 0 })}</p>
                  <div className="flex items-center gap-3 text-xs">
                    <button type="button" onClick={() => copyAdmin(poll, token)} className="u-btn u-btn--sm">
                      {copiedAdminId === poll.id ? t('mypolls.copied') : t('mypolls.copy_admin')}
                    </button>
                    <a href={adminLink(pollBase, poll.id, token)} className="font-medium text-orange-700 dark:text-orange-400 hover:text-orange-800 dark:hover:text-orange-300 hover:underline underline-offset-2">
                      {t('mypolls.open')}
                    </a>
                    <button type="button" onClick={() => forget(poll.id)} className="font-medium text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 underline-offset-2 hover:underline">
                      {t('mypolls.forget')}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {deleteError && <p className="mt-3 text-xs text-red-600 dark:text-red-400">{deleteError}</p>}

      {pending.item && (
        <UndoToast text={t('mypolls.deleted', { title: pending.item.title })} onUndo={pending.undo} />
      )}

      {failed && (
        <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">
          {t.rich('mypolls.some_missing', {
            retry: (
              <button
                type="button"
                onClick={() => setAttempt((n) => n + 1)}
                className="font-medium underline underline-offset-2"
              >
                {t('mypolls.some_missing_retry')}
              </button>
            ),
          })}
        </p>
      )}
    </section>
  )
}

function Heading({ title, count, collapsible, open, onToggle, panelId }: {
  title: string
  count: number
  collapsible: boolean
  open: boolean
  onToggle: () => void
  /** The id of the list this heading folds, for `aria-controls`. */
  panelId: string
}) {
  const badge = count > 0 && (
    <span className="ml-2 rounded-full bg-orange-50 dark:bg-orange-950/40 px-2 py-0.5 text-xs font-bold text-orange-700 dark:text-orange-400 ring-1 ring-orange-200 dark:ring-orange-900">
      {count}
    </span>
  )
  if (!collapsible) {
    return <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">{title}{badge}</h2>
  }
  return (
    <h2>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center gap-1.5 text-left text-base font-extrabold text-slate-900 dark:text-slate-100 hover:text-orange-700 dark:hover:text-orange-400"
      >
        <svg viewBox="0 0 12 12" className={`h-3 w-3 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true">
          <path d="M4 2 L8 6 L4 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {title}
        {badge}
      </button>
    </h2>
  )
}

function PollRow({ as: Tag = 'li', poll, pollBase, selected, onToggleSelect, copied, confirming, busy, onCopy, onAskDelete, onCancelDelete, onDelete, onRunAgain }: {
  /** `div` inside the phone app's swipe row, which is the list item there. */
  as?: 'li' | 'div'
  poll: MyPoll
  pollBase: string
  selected: boolean
  onToggleSelect: () => void
  copied: boolean
  confirming: boolean
  busy: boolean
  onCopy: () => void
  onAskDelete: () => void
  onCancelDelete: () => void
  onDelete: () => void
  /** Absent on a poll still collecting answers. */
  onRunAgain?: () => void
}) {
  const t = useT()
  // The same absolute link the created-poll panel shows, for the same reason:
  // inside the iPhone app the running origin is `capacitor://localhost`, so a
  // BASE-relative href points at nothing shareable. On the web this is a
  // same-origin URL, so it is an ordinary navigation and App routes it.
  const href = pollLink(pollBase, poll.id)
  const confirmed = confirmedLabel(poll)
  const expiry = expiryLabel(poll)
  // No Copy link on a dead poll: it still opens (the host can read the answers
  // it did get), but handing out its link would be sharing something nobody can
  // answer any more.
  const dead = isExpired(poll)
  return (
    // A poll is a row you open: the suite's Orbit corner (BRANDING.md → Boxes,
    // A). It stays a plain list item rather than one big link, because its tick
    // box, Copy link and Delete are controls of their own.
    <Tag className="u-box u-box--orbit u-box--row flex items-start gap-3 bg-white dark:bg-slate-900 px-3 py-3">
      <SelectCheckbox
        checked={selected}
        onChange={onToggleSelect}
        label={t('mypolls.select_poll', { title: poll.title })}
        className="mt-0.5 shrink-0"
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          {/* A plain href, not a router push: App reads the route from the URL on
              load and on popstate, so a normal navigation is the whole story. */}
          <a href={href} className="min-w-0 font-semibold text-slate-900 dark:text-slate-100 hover:text-orange-700 dark:hover:text-orange-400 underline-offset-2 hover:underline">
            {poll.title}
          </a>
          <ValueChip
            size="sm"
            className="shrink-0"
            tone={poll.response_count > 0 || (poll.booking_mode && poll.final_slot_id) ? 'good' : undefined}
          >
            {responsesLabel(poll)}
          </ValueChip>
        </div>

        {/* Summary and actions share a line — this panel sits ABOVE the create
            form, so every line it spends is one the form is pushed down by. It
            wraps to two on a narrow phone, which is the only place it needs to. */}
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {poll.booking_mode && <span className="font-medium text-slate-600 dark:text-slate-300">{t('mypolls.booking_page')} · </span>}
            {pollSummary(poll)}
            {expiry && <> · {expiry}</>}
          </p>
          {!confirming && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
              {onRunAgain && (
                <button type="button" onClick={onRunAgain} className="u-btn u-btn--sm">
                  {t('mypolls.run_again')}
                </button>
              )}
              {!dead && (
                <button
                  type="button"
                  onClick={onCopy}
                  className="u-btn u-btn--sm"
                >
                  {copied ? t('mypolls.copied') : t('mypolls.copy_link')}
                </button>
              )}
              <a href={href} className="font-medium text-orange-700 dark:text-orange-400 hover:text-orange-800 dark:hover:text-orange-300 hover:underline underline-offset-2">
                {t('mypolls.open')}
              </a>
              <button
                type="button"
                onClick={onAskDelete}
                className="font-medium text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 underline-offset-2 hover:underline"
              >
                {t('common.delete')}
              </button>
            </div>
          )}
        </div>

        {confirmed && (
          <p className="mt-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            {poll.booking_mode ? t('mypolls.booked_on', { when: confirmed }) : t('mypolls.confirmed_on', { when: confirmed })}
          </p>
        )}

        {confirming && (
          <ConfirmStrip
            question={deletePrompt(poll)}
            confirmLabel={t('common.delete')}
            busy={busy}
            onConfirm={onDelete}
            onCancel={onCancelDelete}
          />
        )}
      </div>
    </Tag>
  )
}

/** The "are you sure?" line, shared by one row and by the expired batch so both
 *  ask in the same voice and in the same place — under what is about to go. */
function ConfirmStrip({ question, confirmLabel, busy, onConfirm, onCancel }: {
  question: string
  confirmLabel: string
  busy: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const t = useT()
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-red-50 dark:bg-red-950/40 px-3 py-2 ring-1 ring-red-100 dark:ring-red-900/60">
      <p className="text-xs text-slate-700 dark:text-slate-300">{question}</p>
      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="u-btn u-btn--quiet u-btn--sm"
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="u-btn u-btn--danger u-btn--sm"
        >
          {busy ? t('mypolls.deleting') : confirmLabel}
        </button>
      </div>
    </div>
  )
}

const BIN_ICON = (
  <svg viewBox="0 0 16 16" className="h-5 w-5" fill="currentColor" aria-hidden="true">
    <path d="M6.5 1a1 1 0 0 0-1 1v.5H2.75a.75.75 0 0 0 0 1.5h10.5a.75.75 0 0 0 0-1.5H10.5V2a1 1 0 0 0-1-1h-3ZM4.5 5.5h7l-.6 8.1a1.5 1.5 0 0 1-1.5 1.4H6.6a1.5 1.5 0 0 1-1.5-1.4L4.5 5.5Z" />
  </svg>
)
const TICK_ICON = (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="4" y="4" width="16" height="16" rx="4" />
    <path d="m8.5 12.5 2.5 2.5 4.5-5.5" />
  </svg>
)

/**
 * A poll row in the phone app: the SDK's swipe row (LEFT uncovers Delete,
 * RIGHT uncovers Select), and a hold that selects. While anything is ticked
 * the whole row is one tick box, so a tap ticks rather than opening the poll;
 * the row's own tick box stays drawn underneath as the sign of which are.
 */
function PhoneRow({ poll, sel, selecting, onHoldStart, onDelete, children }: {
  poll: MyPoll
  sel: ListSelection
  selecting: boolean
  onHoldStart: (e: TouchEvent) => void
  onDelete: () => void
  children: ReactNode
}) {
  const t = useT()
  if (selecting) {
    const on = sel.has(poll.id)
    return (
      <li className="relative">
        <div aria-hidden="true" className="pointer-events-none" ref={(el) => el?.setAttribute('inert', '')}>
          {children}
        </div>
        <button
          type="button"
          role="checkbox"
          aria-checked={on}
          aria-label={t('mypolls.select_poll', { title: poll.title })}
          onClick={() => sel.toggle(poll.id)}
          className={`absolute inset-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${on ? 'bg-orange-500/10 ring-2 ring-orange-500' : ''}`}
        />
      </li>
    )
  }
  return (
    <li onTouchStart={onHoldStart}>
      <SwipeRow
        id={poll.id}
        left={{
          text: t('mypolls.select'),
          label: t('mypolls.select_poll', { title: poll.title }),
          icon: TICK_ICON,
          tone: 'accent',
          onAction: () => sel.setMany([poll.id], true),
        }}
        right={{
          text: t('common.delete'),
          label: t('mypolls.delete_poll', { title: poll.title }),
          icon: BIN_ICON,
          tone: 'danger',
          onAction: onDelete,
        }}
        // The row's own tick box and Delete link already do both jobs for
        // VoiceOver, TalkBack and a keyboard.
        focusActions={false}
        className="rounded-xl"
      >
        {children}
      </SwipeRow>
    </li>
  )
}

/** "Deleted “Team lunch”. Undo" — at the foot of the screen for six seconds. */
function UndoToast({ text, onUndo }: { text: string; onUndo: () => void }) {
  const t = useT()
  return (
    <div
      role="status"
      className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 z-[1100] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-4 rounded-2xl bg-slate-900 px-4 py-3 text-sm text-white shadow-xl dark:bg-slate-100 dark:text-slate-900"
    >
      <span className="min-w-0 truncate">{text}</span>
      <button type="button" onClick={onUndo} className="shrink-0 font-semibold text-orange-300 dark:text-orange-700">
        {t('mypolls.undo')}
      </button>
    </div>
  )
}
