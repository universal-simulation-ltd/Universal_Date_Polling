import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { askConfirm } from '../native/parts'
import { phoneApp } from '../native/shell'
import { openConsentWindow } from '../native/calendarReturn'
import { Chip, Radio, useLeaveWarning, useRevealOnOpen, useTwoStepDue, useUser, useUniversal, ValueChip } from '@unisim/sdk'
import type { Availability, Poll, PollBranding, PollResponse, Slot } from '../lib/types'
import { deviceOwner, deviceOwnerKnown, onDeviceOwner } from '../lib/deviceOwner'
import { useWhoIsHere } from '../hooks/useDeviceOwner'
import { EMAIL_KEY, NAME_KEY, keepDetail, keptDetail } from '../lib/keptDetails'
import { bookSlot, BookingError, cancelBooking, claimPoll, currentUser, deleteResponse, getPoll, getPollResilient, getRespondentEmails, getResponses, notifyPollHost, notifyRespondents, redeemManageLink, requestManageLink, responseNameForToken, saveResponseEmail, setFinalSlot, signOut, startGuestSession, submitResponse } from '../lib/api'
import { answeredName, editTokenFromHash, forgetAnswered, forgetResponseToken, hashWithoutEditToken, keepAnswered, nameStatus, rememberResponseToken, responseTokens } from '../lib/responseToken'
import { adminTokenFromHash, hashWithoutAdminToken, rememberAdminToken, storedAdminToken } from '../lib/adminLink'
import { hashWithoutManageToken, looksLikeEmail, manageTokenFromHash } from '../lib/manageLink'
import { useGuestSessionSettled, useOtpUser } from '../lib/otpSession'
import { supabase } from '../lib/supabase'
import { themeAttr, themeVars } from '../lib/theme'
import { useThemeStore } from '../stores/themeStore'
import {
  formatCalendarDay, formatDateHeading, formatRange, formatTime, localTimezone, sameCalendarDay, slotDayKey, slotInstant, tzAbbrev,
} from '../lib/time'
import { CONTAINER_POLL } from '../lib/layout'
import { adminLink, appBase, editLink, pollLink } from '../lib/appUrl'
import {
  addConfirmedTimeToCalendar, calendarMessage, calendarMessageOriginOk, calendarStatus, claimCalendar, removeConfirmedTimeFromCalendar, startCalendarConnect,
  type CalendarProvider, type CalendarStatus,
} from '../lib/hostCalendar'
import { guestEmailsForSlot, uniqueEmails, type RespondentContact } from '../lib/confirmedEmail'
import { hostIsEditing } from '../lib/editing'
import { refreshDelay } from '../lib/liveRefresh'
import { replyByPassed, replyBySupported } from '../lib/replyBy'
import { AGAIN_PARAM } from '../lib/runAgain'
import { PURGE_GRACE_DAYS } from '../lib/myPolls'
import { errorMessage } from '../lib/errors'
import AddToCalendar from './AddToCalendar'
import AdminLinkBox from './AdminLinkBox'
import EditLinkBox from './EditLinkBox'
import ReplyBy from './ReplyBy'
import CopyAsText from './CopyAsText'
import CopyEmail from './CopyEmail'
import TimezonePicker from './TimezonePicker'
import { useT } from '../i18n'
import { getT } from '../i18n/runtime'

type Load = 'loading' | 'ready' | 'notfound' | 'error'

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** The host's "email respondents the confirmed time" action, tracked per page
 *  view. 'sent' carries how many addresses were actually emailed. */
type NotifyState =
  | { status: 'idle' }
  | { status: 'sending' }
  | { status: 'sent'; sent: number }
  | { status: 'error'; message: string }

/** The host's "add the confirmed time to my own calendar" action. 'stale' means
 *  the host is connected but only under the old free/busy grant, so the honest
 *  offer is "reconnect", not "try again". */
type CalWriteState =
  | { status: 'idle' }
  | { status: 'working' }
  | { status: 'added'; providers: CalendarProvider[] }
  | { status: 'removed' }
  | { status: 'stale' }
  | { status: 'error'; message: string }

const PROVIDER_LABEL: Record<CalendarProvider, string> = { google: 'Google Calendar', microsoft: 'Outlook' }

/** The guest's booking on a 1:1 page. 'booked' carries how the invite actually
 *  reached them, because that decides what the page can honestly promise: a
 *  provider-sent invitation arrives as a Google/Outlook invite with
 *  accept/decline, and our own .ics arrives as an attachment. */
type BookingState =
  | { status: 'idle' }
  | { status: 'booking' }
  | { status: 'booked'; viaCalendar: boolean; emailed: boolean }
  | { status: 'error'; message: string }

export default function PollPage({ id, pollBase }: { id: string; pollBase: string }) {
  const t = useT()
  const [state, setState] = useState<Load>('loading')
  // The app's light/dark mode — a custom-hex accent renders differently in each.
  const colorMode = useThemeStore((s) => s.effective)
  const [poll, setPoll] = useState<Poll | null>(null)
  const [responses, setResponses] = useState<PollResponse[]>([])
  const [name, setName] = useState(() => keptDetail(NAME_KEY))
  const [email, setEmail] = useState(() => keptDetail(EMAIL_KEY))
  // Filled in for whoever is here: again once it is known who that is, and if
  // they change. What somebody has typed is left alone, except what an account
  // has answered with here: that leaves with it.
  const filledIn = useRef({ name, email })
  const answeredWith = useRef<{ name?: string; email?: string }>({})
  useEffect(() => {
    let owner = deviceOwner()
    const fill = () => {
      const was = filledIn.current
      const theirs = owner ? answeredWith.current : {}
      if (owner) answeredWith.current = {}
      owner = deviceOwner()
      const now = { name: keptDetail(NAME_KEY), email: keptDetail(EMAIL_KEY) }
      filledIn.current = now
      setName((v) => (v === was.name || v === theirs.name ? now.name : v))
      setEmail((v) => (v === was.email || v === theirs.email ? now.email : v))
    }
    fill()
    return onDeviceOwner(fill)
  }, [])
  const [notifyState, setNotifyState] = useState<NotifyState>({ status: 'idle' })
  const [mine, setMine] = useState<Record<string, Availability | undefined>>({})
  // Choices made since the last save, and which saved answer is in the form
  // (see the pre-fill effect).
  const dirtyRef = useRef(false)
  useLeaveWarning(() => dirtyRef.current)
  const prefilledRef = useRef('')
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The name last used here to answer this poll, and the edit tokens held for
  // it by exact name (responseToken.ts), as whoever is here sees them.
  const [answeredAs, setAnsweredAs] = useState<string | null>(() => answeredName(id))
  const [tokens, setTokens] = useState<Record<string, string>>(() => responseTokens(id))
  // The admin links below are read for whoever is here on every draw.
  useWhoIsHere()
  useEffect(() => {
    let was = deviceOwner()
    const join = () => {
      setTokens((held) => ({ ...held, ...responseTokens(id) }))
      setAnsweredAs((name) => answeredName(id) ?? name)
    }
    join()
    return onDeviceOwner(() => {
      const before = was
      was = deviceOwner()
      // Nobody's until now: what this page holds is everybody's, or was given
      // here a moment ago, and stays.
      if (!before) return join()
      // An account has gone. Its keys go with it, and so does its answer, unless
      // there are choices in the form that have not been saved.
      setTokens(responseTokens(id))
      setAnsweredAs(answeredName(id))
      setSavedAt(null)
      setEditLinkState('idle')
      if (dirtyRef.current) return
      prefilledRef.current = ''
      setMine({})
    })
  }, [id])
  const [removing, setRemoving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  // 1:1 booking pages (poll.booking_mode): the guest's own pick, and which slot
  // they chose while the page waits for the reload to catch up.
  const [booking, setBooking] = useState<BookingState>({ status: 'idle' })
  const [pickedSlot, setPickedSlot] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [calStatus, setCalStatus] = useState<CalendarStatus | null>(null)
  const [calWrite, setCalWrite] = useState<CalWriteState>({ status: 'idle' })
  // The addresses respondents left — host-only, and only once a time is
  // confirmed. They pre-fill the calendar guests and the "Copy email" To line.
  // null = not loaded or not the host; a failed load also leaves null, and both
  // features carry on without addresses rather than showing an error.
  const [contacts, setContacts] = useState<RespondentContact[] | null>(null)
  const [contactsLoading, setContactsLoading] = useState(false)
  // Once a time is confirmed, the answer form and the results fold away so the
  // confirmed banner is what the page is about. Either can be reopened, and
  // confirming a time folds them both back.
  const [showRespond, setShowRespond] = useState(false)
  // Unfolding it (Show ▾ swaps the one-line fold for the whole section)
  // scrolls the section fully on screen.
  const respondRevealRef = useRevealOnOpen<HTMLElement>()
  const [showResults, setShowResults] = useState(false)
  // The timezone the viewer has chosen to see times in. Empty = the poll's own
  // timezone (the default). A viewer can switch to their own zone or any other,
  // and every time on the page re-renders in it — the slots' underlying instants
  // never change, only how they're displayed.
  const [displayTz, setDisplayTz] = useState('')

  const viewerTz = localTimezone()

  // Host detection. A poll's host authenticated either through the suite (a
  // Universal ID session, via the SDK client) or as a guest via email OTP (the
  // app's own client). Whoever's uid matches host_user_id is the host, and
  // their client is the one RLS will accept the "confirm slot" update on.
  const { user: suiteUser } = useUser()
  const { supabase: suiteClient } = useUniversal()
  // A suite session that still owes its two-step code is refused the host's
  // own reads (platform 0343): they come back empty, not as errors. The two
  // host reads below wait for the code (ownerReadClientFor), then run again.
  const suiteTwoStep = useTwoStepDue(suiteClient, suiteUser?.id ?? null)
  // Follows this app's client, so a sign-out anywhere — here, the navbar, or
  // another tab — is reflected without a reload.
  const otpUser = useOtpUser()
  const guestSettled = useGuestSessionSettled()

  async function handleSignOut() {
    await signOut()
  }

  // ---- Private admin link (lib/adminLink.ts) --------------------------------
  // Opened as /p/<id>#admin=<token>: read the token once, take it straight out
  // of the address bar (so it is not left on screen, in a screenshot or in a
  // link copied from there), then swap it for host rights with claim_poll.
  const [adminToken] = useState(() => adminTokenFromHash(window.location.hash))
  const [adminClaim, setAdminClaim] = useState<'idle' | 'claiming' | 'done' | 'failed' | 'device_failed' | 'unsupported'>('idle')
  const claimStarted = useRef(false)
  useEffect(() => {
    if (!adminToken) return
    const { pathname, search, hash } = window.location
    window.history.replaceState(window.history.state, '', pathname + search + hashWithoutAdminToken(hash))
  }, [adminToken])
  useEffect(() => {
    // Wait for the poll, and for this app's own session to be known, so a host
    // who is already signed in here is not sent through a claim they don't need.
    if (!adminToken || !poll || otpUser === undefined || !guestSettled || claimStarted.current) return
    claimStarted.current = true
    if (hostClientFor(poll)) {
      void deviceOwnerKnown().then((who) => {
        rememberAdminToken(poll.id, adminToken, who)
        setAdminClaim('done')
      })
      return
    }
    void claimWith(poll.id, adminToken)
    // hostClientFor reads suiteUser/otpUser; claimStarted guards re-entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminToken, poll?.id, otpUser, guestSettled, suiteUser?.id])

  // Swap an admin token for host rights. Not cancelled by a re-render: signing
  // in anonymously changes `otpUser` mid-claim, and the claim must still finish.
  async function claimWith(pollId: string, token: string, from: 'link' | 'device' = 'link') {
    setAdminClaim('claiming')
    const keepFor = deviceOwnerKnown()
    try {
      // The claim makes THIS app's session the host — an anonymous one if
      // there is no session here yet. No email, no account. When a signed-in
      // account owns the poll it stays theirs, and this session manages it
      // alongside them (platform 0358).
      if (!(await currentUser())) await startGuestSession()
      const ok = await claimPoll(supabase, pollId, token)
      if (!ok) { setAdminClaim(from === 'device' ? 'device_failed' : 'failed'); return }
      rememberAdminToken(pollId, token, await keepFor)
      // host_user_id (or viewer_manager_id) has changed, so read the poll
      // again; the session hook has picked up a new anonymous session by now.
      const fresh = await getPollResilient(pollId)
      if (fresh) setPoll(fresh)
      setAdminClaim('done')
    } catch (e) {
      const code = (e as { code?: string } | null)?.code
      setAdminClaim(code === 'PGRST202' || code === '42883' ? 'unsupported' : from === 'device' ? 'device_failed' : 'failed')
    }
  }

  // ---- An emailed manage link (lib/manageLink.ts) ---------------------------
  // Opened as /p/<id>#manage=<token>: out of the address bar at once, then
  // redeemed, which signs this app's client in as the poll's host (the email
  // account the poll was made with). Single use, so it is redeemed once.
  const [manageToken] = useState(() => manageTokenFromHash(window.location.hash))
  const [manageState, setManageState] = useState<'idle' | 'checking' | 'done' | 'failed'>('idle')
  const manageStarted = useRef(false)
  useEffect(() => {
    if (!manageToken) return
    const { pathname, search, hash } = window.location
    window.history.replaceState(window.history.state, '', pathname + search + hashWithoutManageToken(hash))
  }, [manageToken])
  useEffect(() => {
    if (!manageToken || !poll || otpUser === undefined || !guestSettled || manageStarted.current) return
    manageStarted.current = true
    // Already the host here: nothing to redeem (and the link stays unspent).
    if (hostClientFor(poll)) { setManageState('done'); return }
    setManageState('checking')
    void (async () => {
      try {
        const uid = await redeemManageLink(manageToken)
        const fresh = await getPollResilient(poll.id)
        if (fresh) setPoll(fresh)
        setManageState(uid === (fresh ?? poll).host_user_id ? 'done' : 'failed')
      } catch {
        setManageState('failed')
      }
    })()
    // hostClientFor reads suiteUser/otpUser; manageStarted guards re-entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manageToken, poll?.id, otpUser, guestSettled, suiteUser?.id])

  // ---- A respondent's own edit link (lib/responseToken.ts) ------------------
  // Opened as /p/<id>#edit=<token>: same handling as the admin link — read
  // once, out of the address bar at once, then ask which answer it is for.
  const [editToken] = useState(() => editTokenFromHash(window.location.hash))
  const [editLinkState, setEditLinkState] = useState<'idle' | 'ok' | 'failed'>('idle')
  useEffect(() => {
    if (!editToken) return
    const { pathname, search, hash } = window.location
    window.history.replaceState(window.history.state, '', pathname + search + hashWithoutEditToken(hash))
  }, [editToken])
  useEffect(() => {
    if (!editToken || !poll) return
    let live = true
    const before = deviceOwner()
    const keepFor = deviceOwnerKnown()
    responseNameForToken(poll.id, editToken)
      .then((who) => {
        if (!live) return
        if (!who) { setEditLinkState('failed'); return }
        void keepFor.then((owner) => rememberResponseToken(poll.id, who, editToken, owner))
        if (before && deviceOwner() !== before) return
        setTokens((held) => ({ ...held, [who]: editToken }))
        answeredWith.current.name = who
        setName(who)
        setEditLinkState('ok')
      })
      .catch(() => { if (live) setEditLinkState('failed') })
    return () => { live = false }
  }, [editToken, poll?.id])

  useEffect(() => {
    let live = true
    async function load() {
      setState('loading')
      setError(null)
      try {
        // Resilient fetch: the app's Supabase client can still be warming up on
        // the first navigation right after a poll is created, which used to
        // surface a transient error that only a manual refresh cleared. Retrying
        // the load removes the need for that refresh.
        const p = await getPollResilient(id)
        if (!live) return
        if (!p) { setState('notfound'); return }
        setPoll(p)
        setResponses(await getResponses(id))
        setState('ready')
      } catch (e) {
        if (!live) return
        setError(errorMessage(e, t('poll.load_failed')))
        setState('error')
      }
    }
    load()
    return () => { live = false }
  }, [id, reloadKey])

  // The host's own calendar connections, so the confirmed banner can offer to
  // put the time in their diary. Host-only and best-effort — this is a
  // convenience on top of a page that must work for everyone, so a failure
  // leaves calStatus null and simply hides the control.
  useEffect(() => {
    if (!poll) return
    const client = ownerReadClientFor(poll)
    if (!client) { setCalStatus(null); return }
    let live = true
    calendarStatus(client)
      .then((s) => { if (live) setCalStatus(s) })
      .catch(() => { if (live) setCalStatus(null) })
    return () => { live = false }
    // suiteUser/otpUser decide which client (if any) hostClientFor returns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poll?.id, suiteUser?.id, otpUser?.id, suiteTwoStep])

  // Results that update by themselves: re-read the poll and its answers quietly
  // (no "Loading poll…" flash) while the page is on screen, and at once when it
  // comes back to the front. Also how the page opens by itself after the host
  // has changed the times. Never over something this page is in the middle of:
  // an answer that arrives after a save, confirm or booking has started is out
  // of date and is dropped.
  const hostEditingNow = !!poll && hostIsEditing(poll)
  const working = saving || confirming || removing || booking.status === 'booking'
  const workingRef = useRef(working)
  workingRef.current = working
  const workRef = useRef(0)
  useEffect(() => { workRef.current += 1 }, [working])
  const over = !!poll?.expires_at && new Date(poll.expires_at).getTime() < Date.now()
  const refreshing = state === 'ready' && !over
  useEffect(() => {
    if (!refreshing) return
    let live = true
    let inFlight = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let lastActive = Date.now()
    const stamp = () => { lastActive = Date.now() }
    const again = () => {
      clearTimeout(timer)
      if (live && !document.hidden) {
        timer = setTimeout(tick, refreshDelay({ editing: hostEditingNow, idleMs: Date.now() - lastActive }))
      }
    }
    async function tick() {
      if (inFlight || document.hidden) return
      if (workingRef.current) { again(); return }
      inFlight = true
      const work = workRef.current
      try {
        const [p, r] = await Promise.all([getPoll(id), getResponses(id)])
        if (!live || !p || workingRef.current || workRef.current !== work) return
        setPoll((was) => (JSON.stringify(was) === JSON.stringify(p) ? was : p))
        setResponses((was) => {
          if (JSON.stringify(was) === JSON.stringify(r)) return was
          stamp()
          return r
        })
        // Confirmed while this person is part-way through answering: leave the
        // form open rather than folding it away under them.
        if (p.final_slot_id && dirtyRef.current) setShowRespond(true)
      } catch { /* offline, or a hiccup: the next one will do */ } finally {
        inFlight = false
        again()
      }
    }
    const onVisible = () => {
      if (document.hidden) { clearTimeout(timer); return }
      stamp()
      void tick()
    }
    const onOnline = () => void tick()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    window.addEventListener('pointerdown', stamp)
    window.addEventListener('keydown', stamp)
    again()
    return () => {
      live = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('pointerdown', stamp)
      window.removeEventListener('keydown', stamp)
    }
  }, [refreshing, hostEditingNow, id])

  // The host's respondent addresses, for a confirmed ordinary poll. Not on a
  // booking page: its one guest was invited when they booked.
  useEffect(() => {
    const client = poll && poll.final_slot_id && !poll.booking_mode ? ownerReadClientFor(poll) : null
    if (!poll || !client) { setContacts(null); return }
    let live = true
    setContactsLoading(true)
    getRespondentEmails(client, poll.id)
      .then((c) => { if (live) setContacts(c) })
      .catch(() => { if (live) setContacts(null) })
      .finally(() => { if (live) setContactsLoading(false) })
    return () => { live = false }
    // suiteUser/otpUser decide which client (if any) hostClientFor returns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poll?.id, poll?.final_slot_id, poll?.booking_mode, suiteUser?.id, otpUser?.id, suiteTwoStep])

  // Pre-fill the form if this browser has already responded under a known name.
  useEffect(() => {
    if (!poll || !name) return
    // Exact match: the server's key is the exact name, so "sam" is not Sam.
    // Not somebody else's claimed answer (0284): it can't be changed from here,
    // so loading it into the form would only look as if it could.
    const existing = responses.find((r) => r.name === name.trim())
    if (!existing || (existing.claimed && !tokens[existing.name])) return
    // The answers refresh by themselves, so this runs again and again: load a
    // given answer once, and never over choices that haven't been saved yet.
    const loaded = `${existing.name}\n${existing.updated_at ?? ''}`
    if (loaded === prefilledRef.current) return
    if (dirtyRef.current && prefilledRef.current.startsWith(`${existing.name}\n`)) return
    prefilledRef.current = loaded
    dirtyRef.current = false
    setMine(existing.availability)
  }, [poll, responses, name, tokens])

  const expired = !!poll?.expires_at && new Date(poll.expires_at).getTime() < Date.now()

  // Whose is the name in the box? (responseToken.ts → nameStatus.)
  //  - claimed: someone else's answer, protected by its edit token — saving
  //    would be refused, so the page says so and blocks the button;
  //  - unclaimed: an answer from before tokens that this browser didn't give —
  //    saving would replace it, so it warns before the click (usually it IS
  //    the same person on another device);
  //  - similar: the same name in other capitals — a separate answer, but one
  //    nobody reading the results could tell apart.
  const status = nameStatus(name, responses, tokens, answeredAs)
  const nameClash = status === 'unclaimed'
  const myToken = tokens[name.trim()] ?? null
  const myRow = responses.find((r) => r.name === name.trim()) ?? null

  function cycle(slotId: string, value: Availability) {
    dirtyRef.current = true
    setMine((m) => ({ ...m, [slotId]: m[slotId] === value ? undefined : value }))
  }

  async function save() {
    if (!poll) return
    setError(null)
    if (!name.trim()) { setError(t('poll.err_name')); return }
    if (email.trim() && !EMAIL_RE.test(email.trim())) {
      setError(t('poll.err_email'))
      return
    }
    const availability: Record<string, Availability> = {}
    // Only times the poll still has: the host may have changed them since this
    // page loaded, and an answer to a time that no longer exists is noise.
    const current = new Set(poll.slots.map((s) => s.id))
    for (const [k, v] of Object.entries(mine)) if (v && current.has(k)) availability[k] = v
    // A brand-new responder (not this browser editing an existing entry) — used
    // to notify the host once per new person, not on every re-save.
    const isNewResponder = !responses.some((r) => r.name === name.trim())
    setSaving(true)
    // Kept for whoever pressed Save, even if they have signed out by the time
    // the answer is in.
    const before = deviceOwner()
    const keepFor = deviceOwnerKnown()
    const stillHere = () => !before || deviceOwner() === before
    try {
      const token = await submitResponse(poll.id, name, availability, myToken)
      void keepFor.then((who) => {
        if (token) rememberResponseToken(poll.id, name, token, who)
        keepDetail(NAME_KEY, name.trim(), who)
        keepAnswered(poll.id, name.trim(), who)
      })
      if (stillHere()) {
        if (token) setTokens((held) => ({ ...held, [name.trim()]: token }))
        setAnsweredAs(name.trim())
        answeredWith.current.name = name
      }
      if (isNewResponder) void notifyPollHost(poll.id, name.trim())
      // The email row rides on the response row (RLS requires it to exist), so
      // this runs after the availability save. Its failure shouldn't read as
      // "your response wasn't saved" — it was — so it gets its own message.
      try {
        await saveResponseEmail(poll.id, name, email, token ?? myToken)
        void keepFor.then((who) => keepDetail(EMAIL_KEY, email.trim(), who))
        if (stillHere()) answeredWith.current.email = email
      } catch (e) {
        // Say WHY. This was a bare `catch {}`, and it swallowed the reason for
        // the whole life of migration 0115: every save failed with a privilege
        // error the user was never shown, so "try saving again" was advice
        // that could not work. The RPC raises sentences meant to be read.
        const why = errorMessage(e, '')
        setError(why ? t('poll.err_email_store_why', { why }) : t('poll.err_email_store'))
      }
      dirtyRef.current = false
      setResponses(await getResponses(poll.id))
      if (stillHere()) setSavedAt(Date.now())
      else { prefilledRef.current = ''; setMine({}); setName(keptDetail(NAME_KEY)); setEmail(keptDetail(EMAIL_KEY)) }
    } catch (e) {
      setError(errorMessage(e, t('poll.err_save')))
    } finally {
      setSaving(false)
    }
  }

  /** Take this person's answers off the poll — theirs by the edit token this
   *  device holds — or, for the host, anybody's (`who`). */
  async function removeAnswer(who: string, asHost: boolean) {
    if (!poll) return
    const client = asHost ? hostClientFor(poll) : supabase
    if (!client) return
    const question = asHost
      ? t('poll.remove_confirm_host', { name: who })
      : t('poll.remove_confirm_own')
    // A bottom sheet in the phone app, the browser's own question on the web.
    if (!(await askConfirm(question, { confirm: t('poll.remove_confirm_button'), cancel: t('common.cancel'), danger: true }))) return
    setError(null)
    setRemoving(true)
    const owner = deviceOwner()
    try {
      const ok = await deleteResponse(client, poll.id, who, asHost ? null : (tokens[who] ?? null))
      if (!ok) {
        setError(asHost ? t('poll.err_remove_host') : t('poll.err_remove_own'))
        return
      }
      forgetResponseToken(poll.id, who, undefined, owner)
      forgetAnswered(poll.id, who, undefined, owner)
      setTokens(({ [who]: _gone, ...held }) => held)
      if (who === name.trim()) {
        dirtyRef.current = false
        prefilledRef.current = ''
        setMine({})
        setSavedAt(null)
        if (answeredAs === who) setAnsweredAs(answeredName(poll.id))
      }
      setResponses(await getResponses(poll.id))
    } catch (e) {
      setError(errorMessage(e, t('poll.err_remove')))
    } finally {
      setRemoving(false)
    }
  }

  // The client to run a host-only write on: whichever session's uid matches the
  // poll's host. null for everyone else (so non-hosts never see host controls).
  function hostClientFor(p: Poll) {
    if (suiteUser?.id === p.host_user_id) return suiteClient
    if (otpUser && otpUser.id === p.host_user_id) return supabase
    // Not the owner, but managing it through its private admin link (platform
    // 0358): get_poll, asked on this app's client, names that session. Matched
    // on the id so a stale answer can never outlive the session it was for.
    if (otpUser && p.viewer_manager_id && otpUser.id === p.viewer_manager_id) return supabase
    return null
  }

  // hostClientFor, for a READ of the host's own data: not the suite session
  // while it still owes its two-step code, whose answer would be empty.
  function ownerReadClientFor(p: Poll) {
    const client = hostClientFor(p)
    return client === suiteClient && suiteTwoStep !== 'clear' ? null : client
  }

  async function confirmSlot(slotId: string | null) {
    if (!poll) return
    const client = hostClientFor(poll)
    if (!client) return
    setError(null)
    setConfirming(true)
    try {
      await setFinalSlot(client, poll.id, slotId)
      setPoll({ ...poll, final_slot_id: slotId })
      setShowRespond(false)
      setShowResults(false)
      // A different (or cleared) confirmation invalidates any "sent ✓" state
      // shown for the previous slot.
      setNotifyState({ status: 'idle' })
      // Un-confirming should take the event back out of the host's calendar —
      // leaving a diary entry for a time that is no longer the answer is worse
      // than never having added it. Best-effort and silent: the poll update
      // already succeeded, so a calendar hiccup must not read as a failed
      // un-confirm. Re-confirming a DIFFERENT slot needs no cleanup — the
      // server moves the existing event on the next add.
      if (slotId === null && calWrite.status === 'added') {
        setCalWrite({ status: 'idle' })
        void removeConfirmedTimeFromCalendar(client, poll.id).catch(() => {})
      }
    } catch (e) {
      setError(errorMessage(e, t('poll.err_confirm')))
    } finally {
      setConfirming(false)
    }
  }

  /** The guest's booking on a 1:1 page: pick a slot, leave a name and an email,
   *  and it's confirmed there and then. Everything happens server-side in one
   *  call (book-poll-slot) — the claim on the slot and the invitations cannot
   *  come apart, because there is no client path to the first without the
   *  second. */
  async function book(slotId: string) {
    if (!poll) return
    if (!name.trim()) { setBooking({ status: 'error', message: t('poll.err_book_name') }); return }
    if (!EMAIL_RE.test(email.trim())) {
      setBooking({ status: 'error', message: t('poll.err_book_email') })
      return
    }
    setBooking({ status: 'booking' })
    const before = deviceOwner()
    const keepFor = deviceOwnerKnown()
    try {
      const res = await bookSlot(poll.id, slotId, name, email)
      void keepFor.then((who) => {
        keepDetail(NAME_KEY, name.trim(), who)
        keepDetail(EMAIL_KEY, email.trim(), who)
      })
      if (!before || deviceOwner() === before) answeredWith.current = { name, email }
      setPoll({ ...poll, final_slot_id: slotId, final_notified_slot_id: res.invitee ? slotId : poll.final_notified_slot_id })
      setBooking({ status: 'booked', viaCalendar: res.viaCalendar, emailed: res.invitee })
      // Pull the response row back so the banner can say who booked it rather
      // than a bare "Booked". Best-effort and after the state is already set —
      // the booking is done, and a failed refresh must not read as a failed
      // booking.
      try { setResponses(await getResponses(poll.id)) } catch { /* cosmetic */ }
    } catch (e) {
      const message = errorMessage(e, t('poll.err_book'))
      setBooking({ status: 'error', message })
      // Somebody got there first. Reload rather than leaving the page showing
      // times that can no longer be booked — the confirmed banner is the
      // honest view of a page that is now taken.
      if (e instanceof BookingError && e.code === 'already_booked') setReloadKey((k) => k + 1)
    }
  }

  /** Host-only: release a booked 1:1 page so it can be booked again, and tell
   *  the guest it's off. Distinct from un-confirming an ordinary poll, where
   *  nobody was ever promised anything. */
  async function cancelBookedTime() {
    if (!poll) return
    const client = hostClientFor(poll)
    if (!client) return
    setError(null)
    setConfirming(true)
    try {
      const { notified } = await cancelBooking(client, poll.id)
      setPoll({ ...poll, final_slot_id: null, final_notified_slot_id: null })
      setBooking({ status: 'idle' })
      setNotifyState({ status: 'idle' })
      setCalWrite({ status: 'idle' })
      setResponses(await getResponses(poll.id))
      // Cancelling deletes the guest's address — it is the only copy — so if
      // the email didn't go, nothing can send it later and the host is the only
      // one who can put it right. Saying so is not optional.
      if (!notified) {
        setError(t('poll.cancel_not_notified'))
      }
    } catch (e) {
      setError(errorMessage(e, t('poll.err_cancel')))
    } finally {
      setConfirming(false)
    }
  }

  /** Host-only: email the confirmed time (+ .ics) to every respondent who left
   *  an address. Always an explicit click — confirming a slot never auto-sends,
   *  so a host trying out the button can't accidentally spam anyone. */
  async function emailRespondents() {
    if (!poll) return
    const client = hostClientFor(poll)
    if (!client) return
    setNotifyState({ status: 'sending' })
    try {
      const sent = await notifyRespondents(client, poll.id)
      setNotifyState({ status: 'sent', sent })
      if (sent > 0 && poll.final_slot_id) setPoll({ ...poll, final_notified_slot_id: poll.final_slot_id })
    } catch (e) {
      setNotifyState({ status: 'error', message: errorMessage(e, t('poll.err_send')) })
    }
  }

  /** Host-only: put the confirmed time in the host's own connected calendar(s).
   *  Always an explicit click — confirming a slot never silently writes to
   *  someone's diary. */
  async function addToMyCalendar() {
    if (!poll) return
    const client = hostClientFor(poll)
    if (!client) return
    setCalWrite({ status: 'working' })
    try {
      const res = await addConfirmedTimeToCalendar(client, poll.id)
      if (res.touched.length) {
        setCalWrite({ status: 'added', providers: res.touched })
        return
      }
      // Nothing was written. The one case worth its own message is a grant that
      // predates the write scope: "reconnect" is the fix, and "try again" isn't.
      const values = Object.values(res.providers)
      if (values.includes('read_only')) { setCalWrite({ status: 'stale' }); return }
      if (values.includes('reconnect')) {
        setCalWrite({ status: 'error', message: t('poll.cal_expired') })
        void calendarStatus(client).then(setCalStatus).catch(() => {})
        return
      }
      setCalWrite({ status: 'error', message: t('poll.cal_add_failed') })
    } catch (e) {
      setCalWrite({ status: 'error', message: errorMessage(e, t('poll.cal_add_failed')) })
    }
  }

  /** Re-consent under the widened scopes, for a host connected read-only. Opens
   *  the same popup the create screen uses; on success the status is re-read so
   *  the button flips from "reconnect" to "add". */
  async function reconnectForWrite(provider: CalendarProvider) {
    if (!poll) return
    const client = hostClientFor(poll)
    if (!client) return
    try {
      // The one place that asks for the write grant. Everywhere else connects
      // read-only, so this is the only consent screen that mentions creating
      // events — and it appears only once a host has asked for exactly that.
      const url = await startCalendarConnect(client, provider, 'write')
      // A popup on the website; the in-app browser in the phone app
      // (native/calendarReturn.ts), whose return arrives as the same message.
      const popup = await openConsentWindow(url)
      if (!popup) {
        setCalWrite({ status: 'error', message: t('poll.cal_popups') })
        return
      }
      const onMessage = async (e: MessageEvent) => {
        const d = calendarMessage(e.data)
        if (!d || !calendarMessageOriginOk(e.origin, phoneApp())) return
        window.removeEventListener('message', onMessage)
        if (!d.ok) return
        // Claim mode (platform 0308): store the parked tokens with this host's
        // login before re-reading the status.
        if (d.claim) {
          try {
            await claimCalendar(client, d.claim)
          } catch (err) {
            setCalWrite({ status: 'error', message: errorMessage(err, t('poll.cal_claim_failed')) })
            return
          }
        }
        setCalWrite({ status: 'idle' })
        void calendarStatus(client).then(setCalStatus).catch(() => {})
      }
      window.addEventListener('message', onMessage)
    } catch (e) {
      setCalWrite({ status: 'error', message: errorMessage(e, t('poll.cal_reconnect_failed')) })
    }
  }

  if (state === 'loading') return <Centered>{t('poll.loading')}</Centered>
  if (state === 'notfound') return <NotFound pollBase={pollBase} />
  if (state === 'error' || !poll) return <LoadError message={error} onRetry={() => setReloadKey((k) => k + 1)} />


  const slots = [...poll.slots].sort((a, b) => a.start.localeCompare(b.start))
  const dayMode = poll.mode === 'days'
  // A 1:1 booking page rather than a poll: no availability grid, no tally, and
  // the guest's pick IS the confirmation.
  const isBooking = !!poll.booking_mode
  // The timezone times are actually displayed in: the viewer's choice, else the
  // poll's own zone. Instants are always anchored to the poll's zone; only the
  // display formatting follows `activeTz`.
  const activeTz = displayTz || poll.timezone
  // Only spell out a secondary "your time" line when the viewer isn't already
  // looking at their own zone (and the poll is timed).
  const tzNote = !dayMode && activeTz !== viewerTz
  // Anchor tz abbreviations to the first slot's instant, not "now" — a summer
  // page-view of a winter poll would otherwise label GMT times as BST.
  const anchor = slots.length ? slotInstant(slots[0].start, poll.timezone) : new Date()
  // The shareable poll link, stamped into each calendar event's "view or
  // update the poll" line and into the plain-text export. Built rather than
  // read off `window.location`, because in the iPhone app the page we are on
  // is `capacitor://localhost/` — which is neither shareable nor this poll.
  const pollUrl = pollLink(pollBase, id)

  const hostClient = hostClientFor(poll)
  const isHost = !!hostClient
  // Past the reply-by day nobody can answer; the host can still confirm a time
  // or move the day.
  const repliesClosed = !isBooking && replyByPassed(poll)
  // The host has gone back to change the times. They see their own page as
  // normal; everyone else is asked to check back rather than answer times that
  // are about to change (the server refuses those answers too — 0173).
  const editing = !isHost && hostIsEditing(poll)
  // Only the guest-OTP host gets a "signed in" indicator here — a suite user's
  // identity is already visible via the shared navbar's profile/avatar.
  const isOtpHost = !!otpUser && (otpUser.id === poll.host_user_id || otpUser.id === poll.viewer_manager_id)
  // The admin link of a poll created (or claimed) on this device, so the host
  // can copy it again. Read from this device only; never from the server.
  const myAdminToken = isHost ? storedAdminToken(poll.id) : null
  // This browser holds the admin link but none of its sessions manages the
  // poll: the session that did has ended (cleared data, signed out), or
  // another device took the poll before platform 0358 kept the old one on as
  // a manager. Opened without the link, say so and offer to manage it here
  // rather than silently showing the guest view.
  const deviceToken = !isHost && !adminToken ? storedAdminToken(poll.id) : null
  const finalSlot = poll.final_slot_id ? slots.find((s) => s.id === poll.final_slot_id) ?? null : null
  // Everyone free at the confirmed time (calendar guests), and everyone who left
  // an address at all ("Copy email" — the same people "Email respondents"
  // reaches). Both empty for anyone but the host.
  const guests = finalSlot && contacts ? guestEmailsForSlot(responses, contacts, finalSlot.id) : []
  const recipients = contacts ? uniqueEmails(contacts) : []

  return (
    <div data-theme={themeAttr(poll.theme)} style={themeVars(poll.theme, colorMode)} className={`${CONTAINER_POLL} py-8 sm:py-10`}>
      {poll.branding && <BrandingHeader branding={poll.branding} />}
      <header className="text-center">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100 break-words">{poll.title}</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {isBooking
            ? (poll.final_slot_id
                ? t('poll.header_booked')
                : isHost
                  ? t('poll.header_waiting')
                  : t('poll.header_pick'))
            : responses.length === 0 ? t(repliesClosed || expired ? 'poll.results_nobody' : 'poll.header_first') : t.plural('poll.header_responded', responses.length)}
          {!dayMode && (
            <>{' · '}{t.rich('poll.times_in', { tz: <span className="font-medium">{tzAbbrev(activeTz, anchor)}</span> })}</>
          )}
        </p>
        {poll.location && <PollLocation location={poll.location} className="mt-3 justify-center" />}
        {poll.reply_by && !isBooking && !expired && !finalSlot && (
          <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
            {t(repliesClosed ? 'poll.reply_by_closed' : 'poll.reply_by_please', { date: formatCalendarDay(poll.reply_by) })}
          </p>
        )}
      </header>

      {!dayMode && (
        <TimezoneBar
          pollTz={poll.timezone} activeTz={activeTz} viewerTz={viewerTz} at={anchor}
          onChange={setDisplayTz}
        />
      )}

      {editing && (
        <div role="status" className="mt-6 rounded-2xl bg-amber-50 dark:bg-amber-950/40 px-5 py-4 text-center text-sm text-amber-900 dark:text-amber-200 ring-1 ring-amber-200 dark:ring-amber-900">
          <p className="font-semibold">{t('poll.editing_title')}</p>
          <p className="mt-1 text-amber-800 dark:text-amber-200">{t('poll.editing_body')}</p>
        </div>
      )}

      {finalSlot && (
        <ConfirmedBanner
          poll={poll} slot={finalSlot} pollUrl={pollUrl} viewerTz={viewerTz} activeTz={activeTz}
          dayMode={dayMode} isHost={isHost} confirming={confirming} isBooking={isBooking}
          bookedBy={isBooking ? (responses.find((r) => r.availability[finalSlot.id] === 'yes')?.name ?? null) : null}
          onUnconfirm={isBooking ? cancelBookedTime : () => confirmSlot(null)}
          notifyState={notifyState} onNotify={emailRespondents}
          calStatus={calStatus} calWrite={calWrite}
          onAddToMyCalendar={addToMyCalendar} onReconnectCalendar={reconnectForWrite}
          guests={guests} recipients={recipients} recipientsLoading={contactsLoading}
        />
      )}
      {/* The host's only notification channel is email, so a send that failed is
          invisible to them unless the page says so. Host-only: the guest was
          already told at booking time by the response's own flags. */}
      {isHost && finalSlot && poll.booking_notify_failed && (
        <BookingNotifyBanner
          which={poll.booking_notify_failed}
          guest={isBooking ? (responses.find((r) => r.availability[finalSlot.id] === 'yes')?.name ?? null) : null}
        />
      )}
      {isBooking && booking.status === 'booked' && (
        <div className="mt-3 rounded-xl bg-white dark:bg-slate-900 ring-1 ring-slate-200 dark:ring-slate-700 px-4 py-3 text-sm text-slate-700 dark:text-slate-300">
          <span className="font-semibold text-slate-900 dark:text-slate-100">{t('poll.booked_title')}</span>{' '}
          {booking.viaCalendar
            ? t.rich('poll.booked_via_calendar', { email: <span className="font-medium">{email.trim()}</span> })
            : booking.emailed
              ? t.rich('poll.booked_emailed', { email: <span className="font-medium">{email.trim()}</span> })
              : t('poll.booked_not_emailed')}
        </div>
      )}
      {isHost && !finalSlot && !isBooking && responses.length > 0 && (
        <p className="mt-5 text-center text-sm text-slate-500 dark:text-slate-400">
          {t.rich('poll.host_hint', { button: <span className="font-medium text-slate-700 dark:text-slate-300">{t('poll.host_hint_button')}</span> })}
        </p>
      )}
      {isHost && !finalSlot && isBooking && !expired && (
        <p className="mt-5 text-center text-sm text-slate-500 dark:text-slate-400">
          {t('poll.host_booking_hint')}
        </p>
      )}

      {/* Host-only: chase the people who haven't clicked the link. Uses
          `activeTz` rather than the poll's zone so the pasted list reads the
          same as the page it was copied from. Gone once a time is confirmed:
          "which of these work for you?" is the wrong email to send then, and
          the banner's "Copy email" is the right one. */}
      {isHost && !expired && !finalSlot && (
        <section className="mt-5 rounded-2xl bg-white dark:bg-slate-900 shadow-sm ring-1 ring-slate-200 dark:ring-slate-800 p-4 sm:p-5">
          <CopyAsText poll={poll} url={pollUrl} displayTz={activeTz} />
        </section>
      )}

      {hostClient && !expired && !finalSlot && !isBooking && replyBySupported(poll) && (
        <section className="mt-3 rounded-2xl bg-white dark:bg-slate-900 shadow-sm ring-1 ring-slate-200 dark:ring-slate-800 p-4 sm:p-5">
          <ReplyBy
            client={hostClient} pollId={poll.id} timezone={poll.timezone} value={poll.reply_by ?? null}
            onChange={(day) => setPoll((was) => (was ? { ...was, reply_by: day } : was))}
          />
        </section>
      )}

      {adminClaim === 'claiming' && (
        <p role="status" className="mt-3 text-center text-xs text-slate-500 dark:text-slate-400">{t('poll.admin_checking')}</p>
      )}
      {deviceToken && (adminClaim === 'idle' || adminClaim === 'device_failed') && (
        <div role="status" className="mt-4 rounded-lg bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 ring-1 ring-slate-200 dark:ring-slate-800 px-4 py-3 text-sm">
          {adminClaim === 'device_failed' ? t('poll.on_device_failed') : t('poll.on_device_elsewhere')}
          {adminClaim === 'idle' && (
            <button type="button" onClick={() => void claimWith(poll.id, deviceToken, 'device')} className="u-btn u-btn--sm mt-2 block">
              {t('poll.on_device_manage_here')}
            </button>
          )}
        </div>
      )}
      {(adminClaim === 'failed' || adminClaim === 'unsupported') && (
        <div role="status" className="mt-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 ring-1 ring-amber-200 dark:ring-amber-900 px-4 py-3 text-sm">
          {adminClaim === 'failed' ? t('poll.admin_failed') : t('poll.admin_unsupported')}
          {adminClaim === 'failed' && <span className="block mt-1">{t('poll.admin_failed_email')}</span>}
        </div>
      )}
      {manageState === 'checking' && (
        <p role="status" className="mt-3 text-center text-xs text-slate-500 dark:text-slate-400">{t('poll.manage_checking')}</p>
      )}
      {manageState === 'done' && isHost && (
        <div role="status" className="mt-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 ring-1 ring-emerald-200 dark:ring-emerald-900 px-4 py-3 text-sm">
          {t('poll.manage_done')}
        </div>
      )}
      {manageState === 'failed' && !isHost && (
        <div role="status" className="mt-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 ring-1 ring-amber-200 dark:ring-amber-900 px-4 py-3 text-sm">
          {t('poll.manage_failed')}
        </div>
      )}

      {isHost && myAdminToken && (
        <details className="mt-3 text-center">
          <summary className="cursor-pointer text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 underline underline-offset-2">
            {t('poll.admin_link_summary')}
          </summary>
          <AdminLinkBox url={adminLink(pollBase, poll.id, myAdminToken)} hasEmail={isOtpHost && !!otpUser?.email} />
        </details>
      )}

      {!isHost && manageState !== 'checking' && adminClaim !== 'claiming' && (
        <ManageByEmail
          pollId={poll.id}
          base={appBase(pollBase)}
          // Open from the start when the visitor plainly is the host on a new
          // device: an admin link that didn't work, or a spent manage link.
          startOpen={adminClaim === 'failed' || manageState === 'failed'}
        />
      )}

      {isOtpHost && otpUser?.email && (
        <p className="mt-3 text-center text-xs text-slate-500 dark:text-slate-400">
          {t.rich('poll.signed_in_as', {
            email: <span className="font-medium text-slate-500 dark:text-slate-400">{otpUser.email}</span>,
            signout: (
              <button type="button" onClick={handleSignOut} className="underline underline-offset-2 hover:text-slate-600 dark:hover:text-slate-300">
                {t('poll.sign_out')}
              </button>
            ),
          })}
        </p>
      )}

      {expired && (
        <div className="mt-6 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 ring-1 ring-amber-200 dark:ring-amber-900 px-4 py-3 text-sm">
          {t.plural('poll.expired', PURGE_GRACE_DAYS)}
        </div>
      )}

      {/* Book (1:1 pages) — the guest's pick settles it, so there is no grid and
          no save-then-wait. Hidden from the host: a host booking their own page
          would be scheduling a meeting with themselves. */}
      {isBooking && !expired && !finalSlot && !isHost && !editing && (
        <BookingPanel
          poll={poll} slots={slots} dayMode={dayMode} activeTz={activeTz} viewerTz={viewerTz} tzNote={tzNote}
          name={name} email={email} onName={setName} onEmail={setEmail}
          picked={pickedSlot} onPick={setPickedSlot}
          state={booking} onBook={book}
        />
      )}
      {isBooking && !finalSlot && isHost && (
        <OfferedTimes poll={poll} slots={slots} dayMode={dayMode} activeTz={activeTz} viewerTz={viewerTz} tzNote={tzNote} />
      )}

      {/* Respond. Folded once a time is confirmed — the question has been
          answered — but still reachable, since someone may need to say they
          can no longer make it. */}
      {!expired && !repliesClosed && !isBooking && !editing && finalSlot && !showRespond && (
        <FoldedSection
          title={dayMode ? t('poll.respond_title_days') : t('poll.respond_title_times')}
          summary={t('poll.respond_folded')}
          onOpen={() => setShowRespond(true)}
        />
      )}
      {!expired && !repliesClosed && !isBooking && !editing && (!finalSlot || showRespond) && (
        <section ref={respondRevealRef} className="mt-7 rounded-2xl bg-white dark:bg-slate-900 shadow-sm ring-1 ring-slate-200 dark:ring-slate-800 p-5 sm:p-6 pop-in">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {dayMode ? t('poll.respond_title_days') : t('poll.respond_title_times')}
            </h2>
            {finalSlot && <FoldButton onClick={() => setShowRespond(false)} />}
          </div>
          {/* What's being asked, in one line, for a guest who has only ever
              been sent a link — and that there is nothing to sign up for. */}
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {dayMode ? t('poll.respond_intro_days') : t('poll.respond_intro_times')}
          </p>
          <div className="mt-3 flex flex-col sm:flex-row gap-3">
            <label className="block">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{t('poll.your_name')}</span>
              <input
                type="text"
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('poll.name_placeholder')}
                className="mt-1 w-full sm:w-72 h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] outline-none"
              />
            </label>
            <label className="block">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{t('poll.your_email')} <span className="font-normal text-slate-500 dark:text-slate-400">{t('poll.optional')}</span></span>
              <input
                type="email"
                value={email}
                maxLength={320}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('poll.email_placeholder')}
                className="mt-1 w-full sm:w-72 h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] outline-none"
              />
            </label>
          </div>
          {editLinkState === 'ok' && (
            <p role="status" className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-200 dark:ring-emerald-500/30">
              {t('poll.edit_link_ok')}
            </p>
          )}
          {editLinkState === 'failed' && (
            <p role="status" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30">
              {t('poll.edit_link_failed')}
            </p>
          )}
          {status === 'claimed' && (
            <p role="status" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30">
              {t('poll.name_claimed', { name: name.trim() })}
            </p>
          )}
          {nameClash && (
            <p role="status" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30">
              {t('poll.name_unclaimed', { name: name.trim() })}
            </p>
          )}
          {status === 'similar' && (
            <p role="status" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30">
              {t('poll.name_similar', { name: responses.find((r) => r.name.trim().toLowerCase() === name.trim().toLowerCase())?.name ?? '' })}
            </p>
          )}
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {t('poll.email_note')}
          </p>

          <div className="mt-4 space-y-4">
            {groupByDay(slots).map(([day, list]) => (
              <div key={day}>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {dayMode ? formatCalendarDay(day) : formatDateHeading(slotInstant(list[0].start, poll.timezone), activeTz)}
                </div>
                <div className="mt-2 space-y-2">
                  {list.map((s) => {
                    const inst = slotInstant(s.start, poll.timezone)
                    const v = mine[s.id]
                    return (
                      // flex-wrap + a 3.25rem floor on the time: where the three answer
                      // buttons are long (French "Si nécessaire", German "Notfalls")
                      // they move under the time instead of squeezing it to "14:0".
                      <div key={s.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2">
                        <div className="min-w-[3.25rem] flex-1 basis-[3.25rem]">
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{dayMode ? t('poll.all_day') : formatRange(inst, s.durationMins, activeTz)}</div>
                          {tzNote && <div className="text-xs text-slate-500 dark:text-slate-400">{viewerTimeNote(formatTime(inst, viewerTz), inst, activeTz, viewerTz)}</div>}
                        </div>
                        <div className="ml-auto flex shrink-0 gap-1.5">
                          <button
                            type="button"
                            onClick={() => cycle(s.id, 'yes')}
                            aria-pressed={v === 'yes'}
                            className={`h-9 px-3 rounded-md text-sm font-medium ring-1 transition ${v === 'yes' ? 'bg-[var(--accent)] text-white ring-[var(--accent)]' : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 ring-slate-300 dark:ring-slate-600 hover:ring-[var(--accent)]'}`}
                          >
                            {t('poll.answer_yes')}
                          </button>
                          <button
                            type="button"
                            onClick={() => cycle(s.id, 'maybe')}
                            aria-pressed={v === 'maybe'}
                            className={`h-9 px-3 rounded-md text-sm font-medium ring-1 transition ${v === 'maybe' ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] ring-[var(--accent)]' : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 ring-slate-300 dark:ring-slate-600 hover:ring-[var(--accent)]'}`}
                          >
                            {t('poll.answer_maybe')}
                          </button>
                          <button
                            type="button"
                            onClick={() => cycle(s.id, 'no')}
                            aria-pressed={v === 'no'}
                            className={`h-9 px-3 rounded-md text-sm font-medium ring-1 transition ${v === 'no' ? 'bg-rose-600 text-white ring-rose-600' : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 ring-slate-300 dark:ring-slate-600 hover:ring-rose-400'}`}
                          >
                            {t('poll.answer_no')}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={save}
              disabled={saving || removing || status === 'claimed'}
              className="u-btn u-btn--primary"
            >
              {saving ? t('poll.saving') : nameClash ? t('poll.replace_answers', { name: name.trim() }) : t('poll.save_availability')}
            </button>
            {savedAt && <span className="text-sm text-green-600 dark:text-green-400">{t('poll.saved')}</span>}
            {myToken && myRow && (
              <button
                type="button"
                onClick={() => removeAnswer(myRow.name, false)}
                disabled={saving || removing}
                className="ml-auto text-sm font-medium text-slate-500 dark:text-slate-400 underline-offset-2 hover:underline hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-60"
              >
                {removing ? t('poll.removing') : t('poll.remove_my_answers')}
              </button>
            )}
          </div>
          {/* The answer is theirs by the token this device holds; the link is
              how they get back to it from anywhere else. */}
          {myToken && myRow && <EditLinkBox url={editLink(pollBase, poll.id, myToken)} />}
          {/* What happens next — otherwise "Saved" is where a guest's
              understanding of the poll stops. Not for the host, who is the
              one doing the confirming, nor once a time is already set. */}
          {savedAt && !isHost && !finalSlot && (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {email.trim() ? t('poll.next_with_email') : t('poll.next_without_email')}
            </p>
          )}
        </section>
      )}

      {/* Results. A booking page has none: one person picks one time, and the
          confirmed banner above already says which. */}
      {!isBooking && (
      <Results
        poll={poll} slots={slots} responses={responses} viewerTz={viewerTz} activeTz={activeTz} pollUrl={pollUrl}
        isHost={isHost} closed={expired || repliesClosed} confirming={confirming} finalSlotId={poll.final_slot_id}
        onConfirm={confirmSlot}
        foldable={!!finalSlot} open={showResults} onOpenChange={setShowResults}
        onRemove={isHost ? (who) => removeAnswer(who, true) : undefined} removing={removing}
      />
      )}

      {/* The same poll with new dates. Once this one is settled or has closed:
          before that, a second copy is only confusing. */}
      {isHost && (finalSlot || expired) && (
        <div className="mt-8 text-center">
          <a href={`${pollBase}?${AGAIN_PARAM}=${encodeURIComponent(poll.id)}`} className="u-btn">
            {t('poll.run_again')}
          </a>
        </div>
      )}
    </div>
  )
}

/** A slot as one selectable row on a booking page. Shared by the guest's picker
 *  and the host's read-only preview so the two can't drift apart in wording. */
/** "Is this your poll? Manage it on this device": emails the address the poll
 *  was made with a one-time link (lib/manageLink.ts). Whatever the server makes
 *  of the address, the page says the same thing afterwards. */
function ManageByEmail({ pollId, base, startOpen }: { pollId: string; base: string; startOpen: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(startOpen)
  const [addr, setAddr] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'rate_limited' | 'error' | 'bad_email'>('idle')
  useEffect(() => { if (startOpen) setOpen(true) }, [startOpen])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!looksLikeEmail(addr)) { setState('bad_email'); return }
    setState('sending')
    setState(await requestManageLink(pollId, addr, base))
  }

  return (
    <details
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="mt-3 text-center"
    >
      <summary className="cursor-pointer text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 underline underline-offset-2">
        {t('poll.manage_summary')}
      </summary>
      <form onSubmit={send} noValidate className="mt-3 rounded-xl bg-white dark:bg-slate-900 ring-1 ring-slate-200 dark:ring-slate-800 p-4 text-left">
        <p className="text-xs text-slate-600 dark:text-slate-400">{t('poll.manage_body')}</p>
        {state === 'sent' ? (
          <p role="status" className="mt-3 text-sm text-slate-700 dark:text-slate-300">{t('poll.manage_sent')}</p>
        ) : (
          <>
            <label htmlFor="manage-email" className="mt-3 block text-xs font-medium text-slate-700 dark:text-slate-300">{t('poll.manage_email_label')}</label>
            <div className="mt-1 flex items-stretch gap-2">
              <input
                id="manage-email"
                type="email"
                value={addr}
                onChange={(e) => { setAddr(e.target.value); if (state !== 'sending') setState('idle') }}
                autoComplete="email"
                placeholder={t('poll.email_placeholder')}
                className="flex-1 min-w-0 h-10 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900"
              />
              <button type="submit" disabled={state === 'sending'} className="u-btn">
                {state === 'sending' ? t('poll.manage_sending') : t('poll.manage_send')}
              </button>
            </div>
            {(state === 'bad_email' || state === 'rate_limited' || state === 'error') && (
              <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-400">
                {state === 'bad_email' ? t('poll.manage_err_email') : state === 'rate_limited' ? t('poll.manage_rate_limited') : t('poll.manage_error')}
              </p>
            )}
          </>
        )}
      </form>
    </details>
  )
}

function SlotLine({ poll, slot, dayMode, activeTz, viewerTz, tzNote }: {
  poll: Poll; slot: Slot; dayMode: boolean; activeTz: string; viewerTz: string; tzNote: boolean
}) {
  const inst = slotInstant(slot.start, poll.timezone)
  return (
    <>
      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
        {dayMode ? formatCalendarDay(slotDayKey(slot)) : `${formatDateHeading(inst, activeTz)} · ${formatRange(inst, slot.durationMins, activeTz)}`}
      </div>
      {tzNote && <div className="text-xs text-slate-500 dark:text-slate-400">{viewerTimeNote(formatTime(inst, viewerTz), inst, activeTz, viewerTz)}</div>}
    </>
  )
}

/** The 1:1 booking page's whole interaction: pick one time, say who you are,
 *  and it is booked. Deliberately NOT a two-step wizard — a handful of times
 *  and two fields fit on one screen, and the guest can see what they are
 *  committing to at the moment they commit to it.
 *
 *  The email is required here, unlike the optional address on an ordinary poll:
 *  the promise of this page is that an invite arrives, and there is nowhere to
 *  send one without it. */
function BookingPanel({ poll, slots, dayMode, activeTz, viewerTz, tzNote, name, email, onName, onEmail, picked, onPick, state, onBook }: {
  poll: Poll; slots: Slot[]; dayMode: boolean; activeTz: string; viewerTz: string; tzNote: boolean
  name: string; email: string; onName: (v: string) => void; onEmail: (v: string) => void
  picked: string | null; onPick: (id: string | null) => void
  state: BookingState; onBook: (slotId: string) => void
}) {
  const t = useT()
  const busy = state.status === 'booking'
  return (
    <section className="mt-7 rounded-2xl bg-white dark:bg-slate-900 shadow-sm ring-1 ring-slate-200 dark:ring-slate-800 p-5 sm:p-6 pop-in">
      <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
        {dayMode ? t('poll.pick_day') : t('poll.pick_time')}
      </h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        {t('poll.booking_intro')}
      </p>

      <div className="mt-4 space-y-2">
        {slots.map((slot) => {
          const chosen = picked === slot.id
          return (
            // A label round the suite's Radio (BRANDING.md ▸ Switches and
            // ticks), so the whole row picks. A radio cannot be unpicked by
            // itself: the click on the chosen one does that, as the row did.
            <label
              key={slot.id}
              className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${busy ? 'opacity-60' : 'cursor-pointer'} ${
                chosen
                  ? 'border-[var(--accent)] bg-[var(--accent-softer)] ring-1 ring-[var(--accent)]'
                  : 'border-slate-200 dark:border-slate-700 hover:border-[var(--accent)]'
              }`}
            >
              <Radio
                name="booking-slot"
                checked={chosen}
                onChange={() => onPick(slot.id)}
                onClick={() => { if (chosen) onPick(null) }}
                disabled={busy}
                style={{ '--u-chip-accent': 'var(--accent)', '--u-chip-accent-dark': 'var(--accent)' } as CSSProperties}
              />
              <span className="min-w-0">
                <SlotLine poll={poll} slot={slot} dayMode={dayMode} activeTz={activeTz} viewerTz={viewerTz} tzNote={tzNote} />
              </span>
            </label>
          )
        })}
      </div>

      <div className="mt-5 flex flex-col sm:flex-row gap-3">
        <label className="block">
          <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{t('poll.your_name')}</span>
          <input
            type="text"
            value={name}
            maxLength={120}
            onChange={(e) => onName(e.target.value)}
            placeholder={t('poll.name_placeholder')}
            className="mt-1 w-full sm:w-72 h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] outline-none"
          />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{t('poll.your_email')}</span>
          <input
            type="email"
            value={email}
            maxLength={320}
            onChange={(e) => onEmail(e.target.value)}
            placeholder={t('poll.email_placeholder')}
            className="mt-1 w-full sm:w-72 h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] outline-none"
          />
        </label>
      </div>
      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
        {t('poll.booking_email_note')}
      </p>

      {state.status === 'error' && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{state.message}</p>}

      <div className="mt-5">
        <button
          type="button"
          onClick={() => picked && onBook(picked)}
          disabled={busy || !picked}
          className="u-btn u-btn--primary"
        >
          {busy
            ? t('poll.booking')
            : picked
              ? (dayMode ? t('poll.book_day') : t('poll.book_time'))
              : (dayMode ? t('poll.pick_day_above') : t('poll.pick_time_above'))}
        </button>
      </div>
    </section>
  )
}

/** What the host sees on their own un-booked booking page: the times they are
 *  offering, read-only. No confirm buttons — confirming is the guest's job here,
 *  and a host who wants a different set of times makes a new page. */
function OfferedTimes({ poll, slots, dayMode, activeTz, viewerTz, tzNote }: {
  poll: Poll; slots: Slot[]; dayMode: boolean; activeTz: string; viewerTz: string; tzNote: boolean
}) {
  const t = useT()
  return (
    <section className="mt-7 rounded-2xl bg-white dark:bg-slate-900 shadow-sm ring-1 ring-slate-200 dark:ring-slate-800 p-5 sm:p-6">
      <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{dayMode ? t('poll.offering_days') : t('poll.offering_times')}</h2>
      <div className="mt-3 space-y-2">
        {slots.map((slot) => (
          <div key={slot.id} className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2.5">
            <SlotLine poll={poll} slot={slot} dayMode={dayMode} activeTz={activeTz} viewerTz={viewerTz} tzNote={tzNote} />
          </div>
        ))}
      </div>
    </section>
  )
}

/**
 * "A booking was made but we couldn't email you."
 *
 * Amber rather than rose, and the first sentence always says the booking is
 * real: the failure here is a DELIVERY failure, and a red banner over a held
 * slot reads as "your booking broke" — which would send the host chasing a
 * problem that does not exist while missing the one that does.
 */
function BookingNotifyBanner({ which, guest }: { which: 'host' | 'invitee' | 'both'; guest: string | null }) {
  const t = useT()
  const who = guest ?? t('poll.notify_your_guest')
  const whoNode = <span className="font-medium">{who}</span>
  return (
    <div
      role="status"
      className="mt-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 ring-1 ring-amber-200 dark:ring-amber-900 px-4 py-3 text-sm"
    >
      <span className="font-semibold">{t('poll.notify_title')}</span>{' '}
      {which === 'both'
        ? t.rich('poll.notify_both', { who: whoNode })
        : which === 'invitee'
          ? t.rich('poll.notify_invitee', { who: whoNode })
          : t.rich('poll.notify_host', { who: whoNode })}
    </div>
  )
}

function Results({ poll, slots, responses, viewerTz, activeTz, pollUrl, isHost, closed, confirming, finalSlotId, onConfirm, foldable, open, onOpenChange, onRemove, removing }: {
  poll: Poll; slots: Slot[]; responses: PollResponse[]; viewerTz: string; activeTz: string; pollUrl: string
  /** Nobody can answer any more: past its reply-by day, or expired. */
  closed: boolean
  isHost: boolean; confirming: boolean; finalSlotId: string | null
  onConfirm: (slotId: string | null) => void
  /** A time is confirmed, so the results fold down to one line unless `open`. */
  foldable: boolean; open: boolean; onOpenChange: (open: boolean) => void
  /** Host only: take somebody's answers off the poll (junk, a duplicate, or a
   *  respondent who lost their edit link and wants to answer again). */
  onRemove?: (name: string) => void; removing?: boolean
}) {
  const t = useT()
  // Show ▾ swaps the fold for the whole results section: scroll it on screen.
  const revealRef = useRevealOnOpen<HTMLElement>()
  const tally = useMemo(() => {
    return slots.map((s) => {
      const yes = responses.filter((r) => r.availability[s.id] === 'yes').map((r) => r.name)
      const maybe = responses.filter((r) => r.availability[s.id] === 'maybe').map((r) => r.name)
      const no = responses.filter((r) => r.availability[s.id] === 'no').map((r) => r.name)
      return { slot: s, yes, maybe, no }
    })
  }, [slots, responses])

  const maxYes = Math.max(0, ...tally.map((row) => row.yes.length))
  const total = responses.length
  const dayMode = poll.mode === 'days'
  const tzNote = !dayMode && activeTz !== viewerTz

  if (foldable && !open) {
    return (
      <FoldedSection
        title={t('poll.results')}
        summary={total === 0 ? t('poll.results_nobody') : t.plural('poll.results_responded', total)}
        onOpen={() => onOpenChange(true)}
      />
    )
  }

  return (
    <section ref={revealRef} className="mt-7">
      <div className="flex items-center justify-between gap-3 px-1">
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{foldable ? t('poll.results') : t('poll.results_so_far')}</h2>
        {foldable && <FoldButton onClick={() => onOpenChange(false)} />}
      </div>
      {total === 0 ? (
        // Nobody has answered yet: an empty state, so the suite's Viewfinder
        // box with nothing in frame (BRANDING.md → Boxes, D), corners muted.
        <p className="u-box u-box--frame u-box--empty mt-3 text-sm text-slate-500 dark:text-slate-400">
          {t(closed ? 'poll.results_nobody' : isHost ? 'poll.no_responses_host' : 'poll.no_responses_guest')}
        </p>
      ) : (
        <div className="mt-6 space-y-7">
          {groupByDay(slots).map(([day, list]) => (
            // One day's tally: a record carrying values, so the suite's Key box
            // (BRANDING.md → Boxes, C), its neutral tab naming the day. No
            // overflow-hidden (it would clip the tab), so a confirmed row's tint
            // rounds its own last corners.
            <div key={day} className="u-box u-box--key bg-white dark:bg-slate-900 shadow-sm p-0 pt-3">
              <span className="u-box__key">
                {dayMode ? formatCalendarDay(day) : formatDateHeading(slotInstant(list[0].start, poll.timezone), activeTz)}
              </span>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {list.map((s) => {
                  const row = tally.find((x) => x.slot.id === s.id)!
                  const inst = slotInstant(s.start, poll.timezone)
                  const heat = total > 0 ? row.yes.length / total : 0
                  const best = row.yes.length > 0 && row.yes.length === maxYes
                  const isFinal = finalSlotId === s.id
                  return (
                    <div key={s.id} className={`px-4 py-3 last:rounded-b-[10px] ${isFinal ? 'bg-emerald-50/60 dark:bg-emerald-950/30' : ''}`}>
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{dayMode ? t('poll.all_day') : formatRange(inst, s.durationMins, activeTz)}</span>
                          {tzNote && <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">{viewerTimeNote(formatTime(inst, viewerTz), inst, activeTz, viewerTz)}</span>}
                          {isFinal && (
                            <span className="ml-2 inline-block align-middle">
                              <ValueChip size="sm" tone="good">{t('poll.confirmed_chip')}</ValueChip>
                            </span>
                          )}
                          {best && !isFinal && (
                            <span className="ml-2 inline-block align-middle">
                              <Chip size="sm">{t('poll.best_chip')}</Chip>
                            </span>
                          )}
                        </div>
                        <div className="shrink-0 text-sm text-slate-600 dark:text-slate-300">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{row.yes.length}</span>
                          {row.maybe.length > 0 && <span className="text-slate-500 dark:text-slate-400"> · {t.plural('poll.tally_maybe', row.maybe.length)}</span>}
                          {row.no.length > 0 && <span className="text-slate-500 dark:text-slate-400"> · {t.plural('poll.tally_no', row.no.length)}</span>}
                        </div>
                      </div>
                      <div className="mt-2 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="heat-cell h-2 rounded-full" style={{ width: `${Math.max(heat * 100, row.yes.length ? 6 : 0)}%`, ['--heat' as string]: '1' }} />
                      </div>
                      {(row.yes.length > 0 || row.maybe.length > 0 || row.no.length > 0) && (
                        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                          {row.yes.length > 0 && <span className="text-[var(--accent-text)] font-medium">{row.yes.join(', ')}</span>}
                          {row.maybe.length > 0 && <span> {row.yes.length > 0 ? '· ' : ''}{t('poll.names_maybe', { names: row.maybe.join(', ') })}</span>}
                          {row.no.length > 0 && <span> {row.yes.length > 0 || row.maybe.length > 0 ? '· ' : ''}{t('poll.names_no', { names: row.no.join(', ') })}</span>}
                        </p>
                      )}
                      <div className="mt-2 flex items-center justify-end gap-2">
                        {isHost && !isFinal && (
                          <button
                            type="button"
                            onClick={() => onConfirm(s.id)}
                            disabled={confirming}
                            className="u-btn u-btn--sm"
                          >
                            {t('poll.confirm_this_time')}
                          </button>
                        )}
                        {isHost && isFinal && (
                          <button
                            type="button"
                            onClick={() => onConfirm(null)}
                            disabled={confirming}
                            className="u-btn u-btn--sm"
                          >
                            {t('poll.unconfirm')}
                          </button>
                        )}
                        <AddToCalendar poll={poll} slot={s} pollUrl={pollUrl} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      {onRemove && total > 0 && (
        <details className="mt-4 px-1 text-sm">
          <summary className="cursor-pointer select-none text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            {t('poll.remove_an_answer')}
          </summary>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {t('poll.remove_an_answer_hint')}
          </p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {responses.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => onRemove(r.name)}
                  disabled={removing}
                  aria-label={t('poll.remove_name_aria', { name: r.name })}
                  className="u-btn u-btn--danger u-btn--sm"
                >
                  {r.name} <span aria-hidden="true">✕</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

/** The prominent "Confirmed" banner shown to everyone once the host has picked
 *  a final slot — the chosen date/time plus an "Add to calendar" for it. */
function ConfirmedBanner({ poll, slot, pollUrl, viewerTz, activeTz, dayMode, isHost, confirming, isBooking, bookedBy, onUnconfirm, notifyState, onNotify, calStatus, calWrite, onAddToMyCalendar, onReconnectCalendar, guests, recipients, recipientsLoading }: {
  poll: Poll; slot: Slot; pollUrl: string; viewerTz: string; activeTz: string; dayMode: boolean
  isHost: boolean; confirming: boolean
  /** A 1:1 booking rather than a host-confirmed poll slot. Changes what
   *  "Change" means: there is a real person holding this time, so it warns
   *  first and the cancellation is sent for them. */
  isBooking: boolean
  /** Who booked it, on a booking page. */
  bookedBy: string | null
  onUnconfirm: () => void
  notifyState: NotifyState; onNotify: () => void
  calStatus: CalendarStatus | null; calWrite: CalWriteState
  onAddToMyCalendar: () => void; onReconnectCalendar: (provider: CalendarProvider) => void
  /** Host-only, empty for everyone else: who was free at this time (pre-filled
   *  as calendar guests), and every respondent address ("Copy email"). */
  guests: string[]; recipients: string[]; recipientsLoading: boolean
}) {
  const t = useT()
  // Memoize the formatter chain: `inst` and the `when` label each run several
  // Intl.DateTimeFormat passes, and the banner re-renders on every poll refresh.
  // The confirmed time is shown in the viewer's active display zone.
  const { inst, when } = useMemo(() => {
    const i = slotInstant(slot.start, poll.timezone)
    return {
      inst: i,
      when: dayMode
        ? formatCalendarDay(slot.start)
        : `${formatDateHeading(i, activeTz)} · ${formatRange(i, slot.durationMins, activeTz)} ${tzAbbrev(activeTz, i)}`,
    }
    // t.lang: the formatters follow the app's language (lib/time).
  }, [slot.start, slot.durationMins, poll.timezone, activeTz, dayMode, t.lang])
  const tzNote = !dayMode && activeTz !== viewerTz
  // Whether THIS confirmed slot has already been announced by email (stamped
  // server-side after a successful send, so it survives reloads).
  const alreadyNotified = poll.final_notified_slot_id === slot.id
  const sending = notifyState.status === 'sending'

  // The host's own calendars. `connected` providers split into those that can
  // be written to and those still on the old free/busy-only grant; a host with
  // no connection at all sees nothing here (the create screen is where you
  // connect one, and nagging on a finished poll would be noise).
  const connected = (['google', 'microsoft'] as CalendarProvider[]).filter((p) => calStatus?.[p].connected)
  const writable = connected.filter((p) => calStatus?.[p].writable)
  // ⚠️ Connected-but-not-writable splits in two, and only one half is worth a
  // button. `upgradable` is the half a reconnect actually fixes — an old grant
  // from before the write scope. The other half is a provider that CANNOT be
  // written to at all right now (Google, while the server's sensitive-scope
  // hold stands): offering it "reconnect to add it" would send the host round
  // a consent screen that comes back exactly as narrow as it went in.
  const upgradable = connected.filter((p) => !calStatus?.[p].writable && calStatus?.[p].ceiling.writable)
  const staleOnly = upgradable.length > 0 && writable.length === 0
  return (
    // The settled time: a record carrying a value, so the suite's Key box
    // (BRANDING.md → Boxes, C). The tab names it ("✓ Confirmed time", "✓ Booked
    // by …") and stays neutral; the green stays on the card.
    <div className="u-box u-box--key mt-8 border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-5 pb-4 pt-6">
      <span className="u-box__key">
        {isBooking ? (bookedBy ? t('poll.booked_by', { name: bookedBy }) : t('poll.booked')) : t('poll.confirmed_time')}
      </span>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-lg font-bold text-slate-900 dark:text-slate-100 break-words">{when}</div>
          {tzNote && <div className="text-xs text-slate-500 dark:text-slate-400">{viewerTimeNote(formatRange(inst, slot.durationMins, viewerTz), inst, activeTz, viewerTz)}</div>}
          {poll.location && <PollLocation location={poll.location} className="mt-1.5" />}
        </div>
        <div className="flex items-center gap-2">
          {isHost && (
            <button
              type="button"
              onClick={async () => {
                // Un-confirming a poll disappoints nobody — the slot was never
                // promised. Cancelling a BOOKING takes a meeting out of
                // somebody's diary, so it asks first and says who it affects.
                if (isBooking && !(await askConfirm(
                  bookedBy ? t('poll.cancel_booking_named', { name: bookedBy }) : t('poll.cancel_booking_unnamed'),
                  { confirm: t('poll.cancel_booking_confirm'), cancel: t('poll.keep_it'), danger: true },
                ))) return
                onUnconfirm()
              }}
              disabled={confirming}
              className="u-btn u-btn--sm"
            >
              {confirming ? t('poll.working') : t('poll.change')}
            </button>
          )}
          <AddToCalendar poll={poll} slot={slot} pollUrl={pollUrl} guests={guests} />
        </div>
      </div>
      {isHost && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-emerald-200/70 dark:border-emerald-900/70 pt-3">
          <button
            type="button"
            onClick={onNotify}
            disabled={sending}
            className="u-btn u-btn--sm"
          >
            ✉️ {sending
              ? t('poll.sending')
              : isBooking
                ? t('poll.resend')
                : alreadyNotified || notifyState.status === 'sent' ? t('poll.email_again') : t('poll.email_this_time')}
          </button>
          {/* Not on a booking page: its guest already has the invite, and the
              email is written for a group that answered a poll. */}
          {!isBooking && (
            <CopyEmail
              poll={poll} slot={slot} url={pollUrl} displayTz={activeTz}
              recipients={recipients} recipientsLoading={recipientsLoading}
            />
          )}
          <span className="text-xs text-slate-600 dark:text-slate-300">
            {notifyState.status === 'sent' && (
              notifyState.sent > 0
                ? t.plural('poll.sent', notifyState.sent)
                : t('poll.no_one_email')
            )}
            {notifyState.status === 'error' && <span className="text-red-600 dark:text-red-400">{notifyState.message}</span>}
            {notifyState.status === 'idle' && (
              isBooking
                ? (bookedBy ? t('poll.guest_emailed_named', { name: bookedBy }) : t('poll.guest_emailed'))
                : alreadyNotified
                  ? t('poll.respondents_emailed')
                  : t('poll.notify_hint')
            )}
          </span>
        </div>
      )}

      {/* The host's own-calendar control, hidden on a booking page: booking it
          already put the event in their diary (or emailed them a .ics), so the
          button could only ever re-send an event that is already there — and a
          plain re-add carries no attendees, which would quietly patch the
          guest's invitation without telling them. The "Add to calendar" menu
          above is still there for everyone. */}
      {isHost && !isBooking && (writable.length > 0 || upgradable.length > 0) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-emerald-200/70 dark:border-emerald-900/70 pt-2.5">
          {writable.length > 0 ? (
            <button
              type="button"
              onClick={onAddToMyCalendar}
              disabled={calWrite.status === 'working'}
              className="u-btn u-btn--sm"
            >
              📅 {calWrite.status === 'working'
                ? t('poll.adding')
                : calWrite.status === 'added'
                  ? t('poll.update_in_calendar')
                  : writable.length === 1 ? t('poll.add_to_my_provider', { provider: PROVIDER_LABEL[writable[0]] }) : t('poll.add_to_my_calendars')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onReconnectCalendar(upgradable[0])}
              className="u-btn u-btn--sm"
            >
              📅 {t('poll.reconnect_to_add', { provider: PROVIDER_LABEL[upgradable[0]] })}
            </button>
          )}
          <span className="text-xs text-slate-600 dark:text-slate-300">
            {calWrite.status === 'added' && (
              t('poll.added_to', {
                providers: calWrite.providers.length === 2
                  ? t('poll.list_two', { a: PROVIDER_LABEL[calWrite.providers[0]], b: PROVIDER_LABEL[calWrite.providers[1]] })
                  : calWrite.providers.map((p) => PROVIDER_LABEL[p]).join(', '),
              })
            )}
            {calWrite.status === 'stale' && (
              t('poll.cal_stale')
            )}
            {calWrite.status === 'error' && <span className="text-red-600 dark:text-red-400">{calWrite.message}</span>}
            {(calWrite.status === 'idle' || calWrite.status === 'working' || calWrite.status === 'removed') && (
              staleOnly ? t('poll.cal_stale_hint') : t('poll.cal_add_hint')
            )}
          </span>
        </div>
      )}
    </div>
  )
}

/** Whether a location string is a clickable http(s) link (a Teams / Zoom / Meet
 *  URL) rather than a physical place ("Meeting room 5"). */
function isUrlLike(s: string): boolean {
  return /^https?:\/\/\S+$/i.test(s.trim())
}

/** The poll's event location: a link icon + the value, rendered as an anchor for
 *  a meeting URL, or plain text for a physical place. */
function PollLocation({ location, className = '' }: { location: string; className?: string }) {
  const isLink = isUrlLike(location)
  return (
    <div className={`flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300 ${className}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true">
        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z" />
        <circle cx="12" cy="10" r="3" />
      </svg>
      {isLink ? (
        <a href={location} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate font-medium text-[var(--accent-text)] hover:underline underline-offset-2">
          {location}
        </a>
      ) : (
        <span className="min-w-0 break-words font-medium text-slate-700 dark:text-slate-300">{location}</span>
      )}
    </div>
  )
}

/** Tells the viewer which timezone the poll's times are in, and lets them
 *  re-render every time on the page in their own zone (one click) or any other
 *  zone (searchable picker). */
function TimezoneBar({ pollTz, activeTz, viewerTz, at, onChange }: {
  pollTz: string; activeTz: string; viewerTz: string; at: Date
  onChange: (tz: string) => void
}) {
  const t = useT()
  const viewingOwn = activeTz === viewerTz
  const viewingPoll = activeTz === pollTz
  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-sm text-slate-500 dark:text-slate-400">
      <span>
        {t.rich('poll.tz_poll_in', {
          tz: <span className="font-medium text-slate-700 dark:text-slate-300">{tzAbbrev(pollTz, at)}</span>,
          zone: <span className="text-slate-500 dark:text-slate-400">({pollTz})</span>,
        })}
      </span>
      {viewerTz !== pollTz && !viewingOwn && (
        <button
          type="button"
          onClick={() => onChange(viewerTz)}
          className="rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-medium text-[var(--accent-text)] hover:bg-[var(--accent-softer)]"
        >
          {t('poll.tz_show_mine', { tz: tzAbbrev(viewerTz, at) })}
        </button>
      )}
      <TimezonePicker value={activeTz} at={at} onChange={onChange} />
      {!viewingPoll && (
        <button
          type="button"
          onClick={() => onChange(pollTz)}
          className="text-xs text-slate-500 dark:text-slate-400 underline underline-offset-2 hover:text-slate-700 dark:hover:text-slate-300"
        >
          {t('poll.tz_reset')}
        </button>
      )}
    </div>
  )
}

function BrandingHeader({ branding }: { branding: PollBranding }) {
  const t = useT()
  const img = branding.logo_url ?? branding.icon_url
  if (!img && !branding.name) return null
  return (
    <div className="mb-5 flex items-center justify-center gap-2.5">
      {img && <img src={img} alt={branding.name ?? t('poll.brand_alt')} className="h-9 max-w-[200px] object-contain" />}
      {branding.name && (
        <span className={`font-semibold ${img ? 'text-sm text-slate-700 dark:text-slate-300' : 'text-lg text-[var(--accent-text)]'}`}>{branding.name}</span>
      )}
    </div>
  )
}

/** "10:00 your time" — prefixed with the viewer-local DATE ("Thu 11 Jun,
 *  10:00 your time") whenever the slot falls on a different calendar day in
 *  the viewer's zone than in the currently-displayed zone. Without the prefix, a
 *  slot late in the displayed evening reads as the wrong day for a viewer further
 *  east — for a confirmed meeting that's a missed-by-a-day bug. */
function viewerTimeNote(timeText: string, inst: Date, displayTz: string, viewerTz: string): string {
  const t = getT()
  return sameCalendarDay(inst, displayTz, viewerTz)
    ? t('poll.your_time', { time: timeText })
    : t('poll.your_time_dated', { date: formatDateHeading(inst, viewerTz), time: timeText })
}

function groupByDay(slots: Slot[]): [string, Slot[]][] {
  const groups = new Map<string, Slot[]>()
  for (const s of slots) {
    const day = slotDayKey(s)
    if (!groups.has(day)) groups.set(day, [])
    groups.get(day)!.push(s)
  }
  return [...groups.entries()]
}

/** A section folded down to its title and one line, once a time is confirmed.
 *  The whole row is the button — a small target on a card this size would make
 *  the fold feel like a dead end. */
function FoldedSection({ title, summary, onOpen }: { title: string; summary: string; onOpen: () => void }) {
  const t = useT()
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-expanded={false}
      // A card you tap to open its section: the suite's Orbit corner
      // (BRANDING.md → Boxes, A); hover sweeps the arc further round.
      className="u-box u-box--orbit mt-7 flex w-full items-center justify-between gap-3 bg-white dark:bg-slate-900 px-5 py-4 text-left shadow-sm sm:px-6"
    >
      <span className="min-w-0">
        <span className="block text-base font-bold text-slate-900 dark:text-slate-100">{title}</span>
        <span className="mt-0.5 block text-sm text-slate-500 dark:text-slate-400">{summary}</span>
      </span>
      <span className="shrink-0 text-sm font-medium text-[var(--accent-text)]">{t('poll.show')}</span>
    </button>
  )
}

function FoldButton({ onClick }: { onClick: () => void }) {
  const t = useT()
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={true}
      className="shrink-0 text-sm font-medium text-[var(--accent-text)] hover:underline underline-offset-2"
    >
      {t('poll.hide')}
    </button>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-md px-4 py-20 text-center text-slate-500 dark:text-slate-400">{children}</div>
}

/** Shown when a poll fails to load (network hiccup, backend warming up on the
 *  first navigation right after creation). The load already auto-retries; this
 *  gives a one-click retry so the visitor never has to hard-refresh the page. */
function LoadError({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  const t = useT()
  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('poll.load_error_title')}</h1>
      <p className="mt-2 text-slate-600 dark:text-slate-300">{message ?? t('poll.load_error_fallback')}</p>
      <button
        type="button"
        onClick={onRetry}
        className="u-btn u-btn--primary mt-5"
      >
        {t('common.retry')}
      </button>
    </div>
  )
}

function NotFound({ pollBase }: { pollBase: string }) {
  const t = useT()
  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('poll.not_found_title')}</h1>
      <p className="mt-2 text-slate-600 dark:text-slate-300">{t('poll.not_found_body')}</p>
      <a href={pollBase} className="mt-4 inline-block text-sm font-medium text-orange-700 dark:text-orange-400 hover:underline">{t('poll.not_found_create')}</a>
    </div>
  )
}
