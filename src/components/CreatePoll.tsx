import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { phoneApp } from '../native/shell'
import { openConsentWindow, type ConsentWindow } from '../native/calendarReturn'
import { useT, getT } from '../i18n'
import { Chip, SignInDialog, useFileDrop, useLeaveWarning, useRevealOnOpen, useOrg, useOrgBranding, useSubscription, useTwoStepDue, useUniversal, useUser } from '@unisim/sdk'
import type { NewPoll, Poll, PollBranding, PollMode, Slot, Theme } from '../lib/types'
import { isHexTheme, THEMES } from '../lib/types'
import { hexOfTheme, themeAttr, themeVars } from '../lib/theme'
import { adminLinksSupported, createPoll, createPollGated, currentUser, getPollResilient, sendHostCode, startGuestSession, setBookingMode as apiSetBookingMode, setNotifyOnResponse as apiSetNotify, setPollEditing, setPollLocation as apiSetLocation, setPollLanguage, shortId, signOut, updatePollDraft, uploadPollLogo, verifyHostCode } from '../lib/api'
import { EDIT_HEARTBEAT_MS } from '../lib/editing'
import { useOtpUser } from '../lib/otpSession'
import { NEED_MORE_URL, atLimitCopy, isAtLimit, isNearLimit, nearLimitCopy } from '../lib/freeAllowance'
import { useFreeAllowance } from '../lib/useFreeAllowance'
import { SUPABASE_CONFIGURED, supabase } from '../lib/supabase'
import { addLocalDays, formatTime, listTimezones, localTimezone, tzAbbrev, zonedDayAndMinute } from '../lib/time'
import {
  busySegmentsByDay, calendarConfigured, calendarMessage, calendarMessageOriginOk, calendarStatus, claimCalendar, disconnectCalendar, fetchFreeBusy, startCalendarConnect,
  type BusyInterval, type CalendarProvider, type CalendarStatus, type ProviderFetchStatus,
} from '../lib/hostCalendar'
import { suggestFreeSlots, SUGGEST_COUNT } from '../lib/autoSlots'
import type { TextListPoll } from '../lib/textExport'
import AdminLinkBox from './AdminLinkBox'
import CopyAsText from './CopyAsText'
import MyPolls from './MyPolls'
import ReplyBy from './ReplyBy'
import SlotPicker, { useSlotViewDefault, type SlotView } from './SlotPicker'
import ProductLogo from './ProductLogo'
import SettingsDialog from './SettingsDialog'
import { CONTAINER_CREATE, centreScrollTop } from '../lib/layout'
import { useThemeStore } from '../stores/themeStore'
import { adminLink, pollLink } from '../lib/appUrl'
import { deviceOwnerKnown } from '../lib/deviceOwner'
import { hashAdminToken, newAdminToken, rememberAdminToken } from '../lib/adminLink'
import { PURGE_GRACE_DAYS } from '../lib/myPolls'
import { replyBySupported } from '../lib/replyBy'
import { AGAIN_PARAM, againSlots, againValidity } from '../lib/runAgain'
import {
  calendarPromptHidden, onAppPreferencesReset, onOpenAppSettings, setCalendarPromptHidden, type SettingsSection,
} from '../lib/appSettings'

// Labels are read at render (common.days), so they follow the language.
const VALIDITY = [
  { days: 7 },
  { days: 30 },
  { days: 90 },
  // No "never expires": polls are public, link-shared, and we don't want
  // respondent data living on the server forever. 180 days is the long option.
  // An expired poll is deleted PURGE_GRACE_DAYS later by a daily job (0191).
  { days: 180 },
]

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp']
// Source-file ceiling, not the stored size — the upload is downscaled in the
// browser first, so this only needs to be generous enough for a phone photo
// or a Retina screenshot. Matches the hub's org-branding upload.
const MAX_LOGO_BYTES = 10 * 1024 * 1024

// "Suggest times" — how far ahead to look for free space, and how much notice a
// suggested slot has to give (nobody wants to be offered a meeting that starts
// in ten minutes). The slot length copies whatever the host is already
// proposing; a poll with nothing in it yet gets an hour.
const SUGGEST_SCAN_DAYS = 21
const SUGGEST_LEAD_MINS = 60
const SUGGEST_DEFAULT_MINS = 60

type Phase = 'edit' | 'sending' | 'code' | 'creating' | 'done'

export default function CreatePoll({ pollBase }: { pollBase: string }) {
  const t = useT()
  const [title, setTitle] = useState('')
  // The app's light/dark mode — a custom-hex accent renders differently in each.
  const colorMode = useThemeStore((s) => s.effective)
  // `view` drives the slot picker's segmented selector; the stored poll `mode`
  // is derived from it (only "Whole days" is a days poll). It starts null —
  // no view is chosen and no picker is shown until the host picks one, so all
  // three ways of proposing availability are offered evenly. (Before
  // 2026-08-30 it defaulted to the drag-to-pick calendar, which read as the
  // only option with two tabs above it.) A host who has double-tapped one of
  // the three to make it their default (James, 2026-09-30) opens on that one
  // instead; nobody else sees any change.
  const slotViewDefault = useSlotViewDefault().defaultView
  const [view, setView] = useState<SlotView | null>(slotViewDefault === 'none' ? null : slotViewDefault)
  const mode: PollMode = view === 'days' ? 'days' : 'times'
  const [slots, setSlots] = useState<Slot[]>([])
  const [theme, setTheme] = useState<Theme>('orange')
  const [timezone, setTimezone] = useState(localTimezone())
  // Optional EVENT location — a meeting link or a physical place — for the whole
  // poll (not per-slot). Shown to respondents and carried into the export.
  const [location, setLocation] = useState('')
  const [validityDays, setValidityDays] = useState<number | null>(30)
  const [notifyOnResponse, setNotifyOnResponse] = useState(false)
  // "Just the two of us": the shared link becomes a booking page — the one
  // person it was sent to picks a slot and it is booked on the spot, with a
  // calendar invite to both. Opted into here rather than inferred from the
  // response count, so the link's meaning is fixed the moment it is created.
  const [bookingMode, setBookingMode] = useState(false)
  const [email, setEmail] = useState('')
  const [verified, setVerified] = useState(false)

  // Branding inputs (their own collapsible). Guests always edit these directly.
  // A logged-in host's account branding imports automatically and is shown
  // read-only until they opt into overriding it for this one poll.
  const [brandName, setBrandName] = useState('')
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoErr, setLogoErr] = useState<string | null>(null)
  // Logged-in hosts only: false = use the imported account branding as-is.
  const [brandOverride, setBrandOverride] = useState(false)
  // Set when overriding clears the imported logo, so "no logo" is distinct
  // from "no new file picked, keep the account one".
  const [dropOrgLogo, setDropOrgLogo] = useState(false)

  // The settings panel: which section it opened on, or null while it is shut.
  // Everything that used to live in the create form's "More options" fold is in
  // here now, reached from the profile pill's Tune this app ▸ "This poll's options" (App.tsx) — or
  // from the one in-page shortcut, "Change timezone?" beside the picker.
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null)
  const [showBranding, setShowBranding] = useState(false)
  const brandingId = useId()
  // "Customise for this poll" swaps the read-only card for the full editor,
  // which is taller: scroll it fully on screen.
  const brandEditorRevealRef = useRevealOnOpen()
  const [phase, setPhase] = useState<Phase>('edit')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [createdId, setCreatedId] = useState<string | null>(null)
  // Its reply-by day, or undefined where the server has no such thing yet.
  const [createdReplyBy, setCreatedReplyBy] = useState<string | null | undefined>(undefined)
  // The private admin link's token for the poll just created (guest hosts
  // only), shown once on the "live" panel.
  const [createdAdminToken, setCreatedAdminToken] = useState<string | null>(null)

  const colorRef = useRef<HTMLInputElement>(null)
  // The availability block — its heading is the hard stop when the calendar is
  // scrolled into the middle of the screen (see centreCalendar below).
  const availabilityRef = useRef<HTMLDivElement>(null)
  // The picker itself, which is the thing being centred.
  const pickerRef = useRef<HTMLDivElement>(null)
  // The zone the poll is actually in always has a row of its own. The platform
  // list leaves some resolvable zones out — a browser reporting plain 'UTC' is
  // the one everybody meets — and a <select> whose value matches no option
  // silently shows the FIRST one instead, so the settings panel would claim the
  // poll was in Africa/Abidjan while the page said UTC.
  const zones = useMemo(() => {
    const all = listTimezones()
    return all.includes(timezone) ? all : [timezone, ...all]
  }, [timezone])

  // Opened from the profile pill's Tune this app, which is rendered by App and has no
  // way to reach this component's state — hence the window event in between.
  useEffect(() => onOpenAppSettings(setSettingsSection), [])

  // "Change timezone?" opens the panel ON the timezone control rather than at
  // the top of it: the host asked one question, and answering it should not
  // start with reading the booking-page checkbox.
  const tzSelectRef = useRef<HTMLSelectElement>(null)
  useEffect(() => {
    if (settingsSection !== 'timezone') return
    const frame = requestAnimationFrame(() => {
      tzSelectRef.current?.focus()
      tzSelectRef.current?.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [settingsSection])

  // --- Enterprise detection via the suite SDK (cookie SSO in production) ------
  const { user: suiteUser, loading: userLoading } = useUser()
  const { subscription, loading: subLoading } = useSubscription()
  const { org, orgs, loading: orgLoading } = useOrg()
  const orgBranding = useOrgBranding()
  const { supabase: suiteClient } = useUniversal()
  // Owing the two-step code, the suite session is refused its own polls
  // (platform 0343: list_my_polls answers []), so "Your polls" leaves it out
  // until the code is entered, then reads it without a reload.
  const suiteTwoStep = useTwoStepDue(suiteClient, suiteUser?.id ?? null)
  // "Sign in to import your branding" opens the SDK's in-app sign-in rather
  // than linking to the hub: the hub's /login sent a newcomer on to the Assess
  // portal afterwards and dropped the poll they were half-way through.
  const [signInOpen, setSignInOpen] = useState(false)
  const enterprise =
    !!suiteUser &&
    subscription?.tier === 'enterprise' &&
    (subscription.status === 'active' || subscription.status === 'trialing')

  // Any verified Universal ID session (free, pro, or enterprise) — these users
  // skip the email OTP step since they're already authenticated via the suite.
  const suiteLoggedIn = !!suiteUser
  // Free-tier suite users create through the gated RPC, which counts their
  // company's free active polls (platform 0199) before the purchased wallet.
  const freeGated = suiteLoggedIn && !!subscription && subscription.tier === 'free'
  // How many of those free polls are live, from free_allowance_status. Not the
  // app_free_tokens flag: that is only recomputed on a create or delete, so a
  // poll that merely EXPIRED left it reading "full" and the banner below stuck.
  // Null (no company, signed out, any error) means say nothing.
  const { status: pollAllowance, refresh: refreshAllowance } = useFreeAllowance(freeGated)

  // Temporary diagnostic: visit the create page with ?diag=1 to see exactly
  // where enterprise detection stops (session → org → subscription tier).
  const diag = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('diag')
  const [diagRaw, setDiagRaw] = useState<Record<string, unknown> | null>(null)
  useEffect(() => {
    if (!diag || !suiteUser) return
    let live = true
    ;(async () => {
      const out: Record<string, unknown> = {}
      // Which backend is each client actually pointed at?
      out.envUrlHost = (import.meta.env.VITE_SUPABASE_URL as string | undefined ?? 'UNSET').replace(/^https?:\/\//, '')

      const { data: sess } = await suiteClient.auth.getSession()
      out.session = sess.session
        ? { hasAccessToken: !!sess.session.access_token, expiresAt: sess.session.expires_at, userId: sess.session.user?.id }
        : null

      const probe = async (fn: () => PromiseLike<{ error: { message?: string; code?: string } | null; data?: unknown }>) => {
        try {
          const r = await fn()
          return { ok: !r.error, error: r.error?.message ?? null, code: r.error?.code ?? null }
        } catch (e) {
          return { ok: false, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e), code: 'THROWN' }
        }
      }

      // SDK client (suite SSO) — the org query that's failing, plus a trivial one.
      out.sdk_orgMembers = await probe(() =>
        suiteClient.from('org_members').select('org_id, organisations(id, name)').eq('user_id', suiteUser.id))
      out.sdk_subscriptions = await probe(() =>
        suiteClient.from('subscriptions').select('org_id').limit(1))
      // App's OWN client (anon, same project) — does ANY request from this page work?
      // ⚠️ An RPC, not `from('polls')`. This probe answers "does ANY request
      // from this page reach the backend?", and after 0122 a table read returns
      // an empty list rather than an error — which would have made a working
      // backend and a locked-out one look identical here. `get_poll` with an id
      // that cannot exist round-trips properly and returns null.
      out.app_polls = await probe(() => supabase.rpc('get_poll', { p_id: '__diagnostic_probe__' }))

      if (live) setDiagRaw(out)
    })()
    return () => { live = false }
  }, [diag, suiteUser, suiteClient])

  // A logged-in host's poll defaults to their account ("My Company") brand
  // colour. Runs once the signed-in branding resolves — and never again after
  // they start overriding, or a late-arriving org colour would silently undo
  // the swatch they just picked.
  useEffect(() => {
    if (brandOverride) return
    if (suiteLoggedIn && orgBranding.brand_color && isHexTheme(orgBranding.brand_color)) {
      setTheme(orgBranding.brand_color)
    }
  }, [suiteLoggedIn, orgBranding.brand_color, brandOverride])

  /** Switch a logged-in host from the imported branding to editable copies of
   *  it, so "customise" starts from what they already have rather than blank. */
  function startBrandOverride() {
    setBrandName((n) => n || org?.name || '')
    setBrandOverride(true)
  }

  // A returning guest host already has a session of their own — skip the email
  // step. This follows the client rather than reading it once, so signing out
  // from the navbar (which clears this session too) puts the email step back
  // instead of leaving the old address on screen as "verified".
  const guestUser = useOtpUser()

  // Whether the server takes private admin links yet (see lib/adminLink.ts).
  // Until it does, a guest host confirms an email address exactly as before;
  // once it does, the email is optional — only needed for response alerts, a
  // booking page's emails, or finding the poll from another device.
  const [adminOk, setAdminOk] = useState(false)
  useEffect(() => {
    if (!SUPABASE_CONFIGURED || suiteLoggedIn) return
    let live = true
    void adminLinksSupported().then((ok) => { if (live) setAdminOk(ok) })
    return () => { live = false }
  }, [suiteLoggedIn])
  // A guest with no email at all: their poll is managed by its admin link.
  const emailOptional = adminOk && !suiteLoggedIn && !verified
  useEffect(() => {
    if (!SUPABASE_CONFIGURED) return
    if (guestUser === undefined) return
    if (guestUser?.email) {
      setEmail(guestUser.email)
      setVerified(true)
    } else {
      setVerified(false)
    }
  }, [guestUser])

  // --- Host-calendar free/busy overlay (Phase 3) ------------------------------
  // Any authenticated host (suite session or a returning guest's OTP session)
  // can connect Google / Microsoft; tokens live server-side, and the week view
  // shades the returned busy intervals. Everything below is a convenience
  // layer — a fetch failure just means no shading.
  const hasSession = suiteLoggedIn || verified
  const calClient = suiteLoggedIn ? suiteClient : supabase
  const [calStatus, setCalStatus] = useState<CalendarStatus | null>(null)
  const [calError, setCalError] = useState<string | null>(null)
  const [calBusy, setCalBusy] = useState<BusyInterval[]>([])
  // In-flight busy reads. A count, not a boolean: weeks are fetched
  // independently and a fast one finishing must not clear the indicator while
  // a slower one is still running. Without this an empty grid says both
  // "you're free" and "still loading", which are opposite answers.
  const [calSyncing, setCalSyncing] = useState(0)
  const fetchedWeeksRef = useRef(new Set<string>())
  const lastWeekRef = useRef<Date | null>(null)

  // "Don't show again" on the connect-a-calendar prompt. It is an offer, not a
  // step, so a host who has decided against it says so once and never sees it
  // again — on this browser, on every poll. Nothing is taken away: this poll's options
  // connects a calendar too, and offers this prompt back.
  const [calPromptHidden, setCalPromptHidden] = useState(calendarPromptHidden)
  // Tune this app ▸ Reset to defaults offers the prompt back at once, not on
  // the next visit.
  useEffect(() => onAppPreferencesReset(() => setCalPromptHidden(false)), [])
  function hideCalPrompt() {
    setCalendarPromptHidden(true)
    setCalPromptHidden(true)
  }
  function restoreCalPrompt() {
    setCalendarPromptHidden(false)
    setCalPromptHidden(false)
  }

  const anyConnected = !!calStatus && (calStatus.google.connected || calStatus.microsoft.connected)
  const anyConfigured = !!calStatus && (calStatus.configured.google || calStatus.configured.microsoft)
  // Providers you could still connect: configured server-side, not yet linked.
  // Drives both offers — the prompt beside the calendar, where the shading it
  // produces appears, and the same buttons in this poll's options for a host who has
  // dismissed that prompt. Covers the "Google connected, Outlook not" case in
  // each place, so a second calendar is added wherever the host is looking.
  const connectable = {
    google: !!calStatus && calStatus.configured.google && !calStatus.google.connected,
    microsoft: !!calStatus && calStatus.configured.microsoft && !calStatus.microsoft.connected,
  }
  const anyConnectable = connectable.google || connectable.microsoft

  // Refs mirror the values the stable week-change callback needs — the picker
  // holds onto one callback identity, so it must read current state.
  const anyConnectedRef = useRef(anyConnected)
  anyConnectedRef.current = anyConnected
  const calClientRef = useRef(calClient)
  calClientRef.current = calClient

  useEffect(() => {
    if (!hasSession || !SUPABASE_CONFIGURED) return
    let live = true
    calendarStatus(calClient)
      .then((s) => { if (live) setCalStatus(s) })
      .catch(() => { /* feature stays hidden */ })
    return () => { live = false }
    // calClient is derived from suiteLoggedIn, which is already a dep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSession, suiteLoggedIn])

  // Guests without a session yet: all we need to know is whether any provider
  // is configured, to decide whether the verify-and-connect prompt exists.
  // (Their calendar can't connect until they verify — tokens key off a uid.)
  const [calProviders, setCalProviders] = useState<{ google: boolean; microsoft: boolean } | null>(null)
  useEffect(() => {
    if (hasSession || !SUPABASE_CONFIGURED) return
    let live = true
    calendarConfigured(supabase)
      .then((c) => { if (live) setCalProviders(c) })
      .catch(() => { /* prompt stays hidden */ })
    return () => { live = false }
  }, [hasSession])

  // The verify-your-email mini-flow inside the calendar prompt (guests only).
  // Reuses the same OTP the create step uses, just run earlier — so once it
  // succeeds, `verified` flips, the connect buttons appear, AND the eventual
  // create skips its own code step.
  const [calAuthPhase, setCalAuthPhase] = useState<'idle' | 'sending' | 'code' | 'verifying'>('idle')
  const [calCode, setCalCode] = useState('')

  async function calSendCode() {
    setCalError(null)
    if (!EMAIL_RE.test(email)) { setCalError(t('create.err_email_first')); return }
    setCalAuthPhase('sending')
    try {
      await sendHostCode(email)
      setCalAuthPhase('code')
    } catch (e) {
      setCalError(messageOf(e))
      setCalAuthPhase('idle')
    }
  }

  async function calVerifyCode() {
    setCalError(null)
    if (!calCode.trim()) { setCalError(t('create.err_code')); return }
    setCalAuthPhase('verifying')
    try {
      await verifyHostCode(email, calCode)
      setVerified(true)
      setCalAuthPhase('idle')
      setCalCode('')
    } catch (e) {
      setCalError(messageOf(e))
      setCalAuthPhase('code')
    }
  }

  const onWeekChange = useCallback((weekStart: Date) => {
    lastWeekRef.current = weekStart
    if (!anyConnectedRef.current) return
    const key = weekStart.toDateString()
    if (fetchedWeeksRef.current.has(key)) return
    fetchedWeeksRef.current.add(key)
    setCalSyncing((n) => n + 1)
    fetchFreeBusy(calClientRef.current, weekStart.toISOString(), addLocalDays(weekStart, 7).toISOString())
      .then(({ busy, providers }) => {
        setCalBusy((prev) => [...prev, ...busy])
        // A failed provider read must not look like an empty calendar — say so.
        // getT(), not the render's `t`: this callback keeps one identity.
        const gFailed = providers.google === 'error'
        const mFailed = providers.microsoft === 'error'
        if (gFailed || mFailed) {
          setCalError(getT()(gFailed && mFailed ? 'create.cal_read_failed_both' : gFailed ? 'create.cal_read_failed_google' : 'create.cal_read_failed_outlook'))
        }
        if (providers.google === 'reconnect' || providers.microsoft === 'reconnect') {
          // The server dropped the dead grant; refresh so the row shows it.
          setCalError(getT()('create.cal_expired'))
          calendarStatus(calClientRef.current).then(setCalStatus).catch(() => {})
        }
      })
      .catch(() => { fetchedWeeksRef.current.delete(key) })
      .finally(() => setCalSyncing((n) => Math.max(0, n - 1)))
  }, [])

  // Once a calendar is (re)connected, backfill the week already on screen.
  useEffect(() => {
    if (anyConnected && lastWeekRef.current) onWeekChange(lastWeekRef.current)
  }, [anyConnected, onWeekChange])

  /** Re-read the connection status and refetch the visible week's busy times.
   *  Used after the connect popup finishes, so the grid fills in where the
   *  host is already looking instead of waiting for a page reload. */
  const refreshCalendar = useCallback(() => {
    fetchedWeeksRef.current.clear()
    setCalBusy([])
    calendarStatus(calClientRef.current)
      .then((s) => {
        setCalStatus(s)
        // Written straight to the ref as well as to state: onWeekChange reads
        // the ref, and it would otherwise still hold the pre-connect value for
        // this tick and skip the fetch we are here to make.
        anyConnectedRef.current = s.google.connected || s.microsoft.connected
        if (anyConnectedRef.current && lastWeekRef.current) onWeekChange(lastWeekRef.current)
      })
      .catch(() => {})
  }, [onWeekChange])

  /** The popup is *supposed* to end on our calendar-connected page, which
   *  postMessages the outcome and closes itself. Don't depend on it: that
   *  message is lost whenever the popup never runs that page — a stale service
   *  worker serving the SPA shell has done exactly that, and a browser that
   *  partitions the provider's cookies can strand it too. So when the window
   *  goes away, refresh regardless. Both routes are idempotent, so receiving a
   *  message *and* seeing the close is harmless. */
  const watchPopup = useCallback((popup: ConsentWindow) => {
    const timer = window.setInterval(() => {
      if (!popup.closed) return
      window.clearInterval(timer)
      refreshCalendar()
    }, 500)
    // A popup the host abandons must not leave an interval running for the
    // life of the page.
    window.setTimeout(() => window.clearInterval(timer), 5 * 60_000)
  }, [refreshCalendar])

  // The connect popup ends on our own static calendar-connected.html (the
  // edge function 302s it there), which postMessages back; refresh on success.
  useEffect(() => {
    async function onMsg(e: MessageEvent) {
      if (!calendarMessageOriginOk(e.origin, phoneApp())) return
      const d = calendarMessage(e.data)
      if (!d) return
      if (d.ok) {
        setCalError(null)
        fetchedWeeksRef.current.clear()
        setCalBusy([])
        // Claim mode (platform 0308): the tokens are stored only now, with
        // this host's login, before the status is re-read.
        if (d.claim) {
          try {
            await claimCalendar(calClientRef.current, d.claim)
          } catch (err) {
            setCalError(messageOf(err))
            return
          }
        }
        calendarStatus(calClientRef.current).then(setCalStatus).catch(() => {})
      } else {
        setCalError(getT()('create.cal_cancelled'))
      }
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [])

  async function connectCalendar(provider: CalendarProvider) {
    setCalError(null)
    try {
      const url = await startCalendarConnect(calClient, provider)
      // A popup on the website; the in-app browser in the phone app, which
      // comes back through the app's own scheme (native/calendarReturn.ts).
      const popup = await openConsentWindow(url)
      if (!popup) setCalError(t('create.popup_blocked'))
      else watchPopup(popup)
    } catch (e) {
      setCalError(messageOf(e))
    }
  }

  async function disconnectCal(provider: CalendarProvider) {
    setCalError(null)
    try {
      await disconnectCalendar(calClient, provider)
      setCalBusy([])
      fetchedWeeksRef.current.clear()
      setCalStatus(await calendarStatus(calClient))
    } catch (e) {
      setCalError(messageOf(e))
    }
  }

  // --- Suggest times out of the host's free space -----------------------------
  // Four options, weekdays only, 10:00–16:00 in the poll's timezone, at most one
  // morning and one afternoon a day. The picking is pure (`suggestFreeSlots`);
  // all that happens here is fetching the range it reasons over and folding the
  // result into the slot list the host can then drag around.
  const [suggesting, setSuggesting] = useState(false)
  const [suggestNote, setSuggestNote] = useState<string | null>(null)
  // Which day the calendar view should show afterwards — free space can be a
  // fortnight out, and slots off-screen look like nothing happened.
  const [calFocus, setCalFocus] = useState<{ day: string } | null>(null)

  // Copy the length the host is already proposing. The 10–4 window is six
  // hours, but a slot longer than half of it can't leave room for both a
  // morning and an afternoon option — and a days-mode leftover (1440) is
  // meaningless here — so anything over two hours falls back to the default.
  const lastDuration = slots[slots.length - 1]?.durationMins
  const suggestDuration = lastDuration > 0 && lastDuration <= 120 ? lastDuration : SUGGEST_DEFAULT_MINS

  async function suggestTimes() {
    setCalError(null)
    setSuggestNote(null)
    setSuggesting(true)
    try {
      // Fetch the whole scan range rather than reusing whichever weeks the grid
      // has loaded: the answer has to come from the host's real diary, not from
      // how far they happen to have scrolled.
      const now = new Date()
      const { busy, providers } = await fetchFreeBusy(
        calClient,
        now.toISOString(),
        addLocalDays(now, SUGGEST_SCAN_DAYS + 1).toISOString(),
      )
      // Half a diary would propose times the host isn't free for, so a failed
      // provider stops the suggestion instead of quietly narrowing it.
      const failed = (s: ProviderFetchStatus) => s === 'error' || s === 'reconnect'
      if (failed(providers.google) || failed(providers.microsoft)) {
        if (providers.google === 'reconnect' || providers.microsoft === 'reconnect') {
          setCalError(t('create.cal_expired_suggest'))
          calendarStatus(calClientRef.current).then(setCalStatus).catch(() => {})
        } else {
          setCalError(t('create.cal_read_failed_suggest'))
        }
        return
      }
      // The grid may as well have the freshly-read range too (overlapping
      // intervals merge into the same shading).
      setCalBusy((prev) => [...prev, ...busy])

      const nowThere = zonedDayAndMinute(now, timezone)
      const found = suggestFreeSlots({
        busyByDay: busySegmentsByDay([...calBusy, ...busy], timezone),
        fromDay: nowThere.day,
        fromMin: nowThere.min + SUGGEST_LEAD_MINS,
        days: SUGGEST_SCAN_DAYS,
        durationMins: suggestDuration,
        count: SUGGEST_COUNT,
        existing: slots,
      })
      if (!found.length) {
        setSuggestNote(t.plural('create.suggest_none', SUGGEST_SCAN_DAYS, { from: clockAt(10), to: clockAt(16) }))
        return
      }
      const next = [...slots, ...found.map((s) => ({ id: shortId(6), ...s }))]
      next.sort((a, b) => a.start.localeCompare(b.start))
      setSlots(next)
      setCalFocus({ day: found[0].start.slice(0, 10) })
      setSuggestNote(
        found.length < SUGGEST_COUNT
          ? t('create.suggest_some', { found: t.num(found.length), total: t.num(SUGGEST_COUNT) })
          : t.plural('create.suggest_added', found.length),
      )
    } catch (e) {
      setCalError(messageOf(e))
    } finally {
      setSuggesting(false)
    }
  }

  // Busy shading in the poll's timezone — the frame the grid's slots use.
  const busyByDay = useMemo(
    () => (anyConnected ? busySegmentsByDay(calBusy, timezone) : undefined),
    [anyConnected, calBusy, timezone],
  )

  const logoPreview = useMemo(() => (logoFile ? URL.createObjectURL(logoFile) : null), [logoFile])
  useEffect(() => () => { if (logoPreview) URL.revokeObjectURL(logoPreview) }, [logoPreview])

  // What the Logo control shows while overriding: a freshly picked file wins,
  // otherwise a logged-in host still has their account logo until they remove
  // it — so the preview matches what buildBranding will actually store.
  const orgLogoSrc = orgBranding.logo_url ?? orgBranding.icon_url
  const shownLogo = logoPreview ?? (suiteLoggedIn && !dropOrgLogo ? orgLogoSrc : null)

  // The mark shown beside the app logo at the top of the page. Same sources as
  // `shownLogo`, but the SQUARE icon is preferred over the wide logo, because
  // this one sits next to a 24px app tile rather than in a branding row.
  const mastheadMark = logoPreview
    ?? (suiteLoggedIn && !dropOrgLogo ? (orgBranding.icon_url ?? orgBranding.logo_url) : null)

  // The picked file is shrunk in the browser at upload time (uploadPollLogo),
  // so a camera-sized original is fine — this gate only stops files so big
  // that decoding one would be the problem.
  // One small button in the branding row, so no drop target — but the SDK's
  // input resets its value, which is what makes picking the SAME logo again
  // (after a Remove, or after a rejected file) fire at all.
  const logoPicker = useFileDrop({
    onFiles: (files) => onPickLogo(files[0] ?? null),
    accept: 'image/png,image/jpeg,image/webp',
    multiple: false,
    clickToBrowse: false,
  })

  function onPickLogo(file: File | null) {
    setLogoErr(null)
    if (!file) { setLogoFile(null); return }
    if (!LOGO_TYPES.includes(file.type)) { setLogoErr(t('create.logo_type')); return }
    if (file.size > MAX_LOGO_BYTES) { setLogoErr(t('create.logo_size')); return }
    setLogoFile(file)
  }

  // Bumped every time the host asks for the Calendar view; the effect below
  // does the scrolling once React has actually put the grid on the page. A
  // counter rather than a boolean, so picking Calendar again — the "I meant
  // it, show me" click — scrolls again instead of doing nothing.
  const [centreCalendar, setCentreCalendar] = useState(0)

  useEffect(() => {
    if (centreCalendar === 0 || view !== 'calendar') return
    // One frame later: the grid is mounted by this effect's own render, but its
    // height is only measurable once the browser has laid it out.
    const frame = requestAnimationFrame(() => {
      const picker = pickerRef.current
      const section = availabilityRef.current
      if (!picker || !section) return
      const pickerBox = picker.getBoundingClientRect()
      const top = centreScrollTop({
        targetTop: window.scrollY + pickerBox.top,
        targetHeight: pickerBox.height,
        titleTop: window.scrollY + section.getBoundingClientRect().top,
        viewportHeight: window.innerHeight,
        stickyHeight: stickyBarHeight(),
      })
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      window.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' })
    })
    return () => cancelAnimationFrame(frame)
  }, [centreCalendar, view])

  function changeView(next: SlotView) {
    // Asked for the calendar → bring it to the middle of the screen, whether or
    // not this is a change of view. The grid is the tall one, it opens below
    // the fold on a laptop, and a tab that appears to do nothing is a tab
    // people press twice.
    if (next === 'calendar') setCentreCalendar((n) => n + 1)
    if (next === view) return
    // Clear only when crossing the timed↔days boundary — those slot shapes
    // aren't interchangeable. Switching form↔calendar keeps the same slots.
    if ((next === 'days') !== (view === 'days')) setSlots([])
    setView(next)
  }

  function validateDraft(): string | null {
    if (!title.trim()) return t('create.err_title')
    if (slots.length === 0) return mode === 'days' ? t('create.err_add_day') : t('create.err_add_time')
    if (!suiteLoggedIn && !verified) {
      if (!emailOptional || email.trim()) {
        if (!EMAIL_RE.test(email)) return t('create.err_email')
      } else if (bookingMode) {
        return t('create.err_booking_email')
      } else if (notifyOnResponse) {
        return t('create.err_alerts_email')
      }
    }
    return null
  }

  function buildBranding(uploadedLogoUrl: string | null): PollBranding | null {
    // Signed in and happy with the import → brand from the account
    // ("My Company") as-is. If the account has no branding set, the poll
    // simply carries none.
    if (suiteLoggedIn && !brandOverride) {
      const hasOrgBranding = !!(org?.name || orgBranding.logo_url || orgBranding.icon_url || orgBranding.brand_color)
      if (!hasOrgBranding) return null
      return {
        source: 'org',
        name: org?.name ?? null,
        logo_url: orgBranding.logo_url,
        icon_url: orgBranding.icon_url,
        brand_color: orgBranding.brand_color,
      }
    }
    const name = brandName.trim() || null
    if (suiteLoggedIn) {
      // Overriding: a freshly uploaded logo wins, otherwise keep the account's
      // (unless the host explicitly removed it). Still `source: 'org'` — the
      // poll belongs to an account, it's just carrying per-poll overrides.
      const logo = uploadedLogoUrl ?? (dropOrgLogo ? null : orgBranding.logo_url)
      const icon = uploadedLogoUrl || dropOrgLogo ? null : orgBranding.icon_url
      if (!name && !logo && !icon) return null
      return { source: 'org', name, logo_url: logo, icon_url: icon, brand_color: hexOfTheme(theme) }
    }
    if (!name && !uploadedLogoUrl) return null
    return { source: 'guest', name, logo_url: uploadedLogoUrl, icon_url: null, brand_color: hexOfTheme(theme) }
  }

  function draft(branding: PollBranding | null): NewPoll {
    const expires_at =
      validityDays == null ? null : new Date(Date.now() + validityDays * 86_400_000).toISOString()
    return {
      id: shortId(), title, timezone, mode, slots, theme, branding,
      location: location.trim() || null, booking_mode: bookingMode, expires_at,
    }
  }

  // "← Change the times" on the live panel. The poll being edited in place; the
  // client that created it (the host's own session, the only one the edit RPCs
  // accept); and the draft as it was, so Cancel can put it back.
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editError, setEditError] = useState<string | null>(null)
  const createdClientRef = useRef<typeof suiteClient | null>(null)
  const beforeEditRef = useRef<{
    title: string; timezone: string; view: SlotView | null; slots: Slot[]; location: string
    theme: Theme; bookingMode: boolean; validityDays: number | null; notifyOnResponse: boolean
  } | null>(null)

  // A poll half made, or half changed: asked about before the tab closes, and
  // before switching between a personal and a work account (a reload).
  const was = beforeEditRef.current
  // What the form opened with: empty, or an earlier poll run again.
  const [start, setStart] = useState<{ title: string; location: string; slots: Slot[] }>({ title: '', location: '', slots: [] })
  useLeaveWarning(
    phase !== 'done' &&
      (editingId && was
        ? title !== was.title || location !== was.location || JSON.stringify(slots) !== JSON.stringify(was.slots)
        : title.trim() !== start.title.trim() || location.trim() !== start.location.trim() ||
          JSON.stringify(slots) !== JSON.stringify(start.slots) || !!logoFile),
  )

  // Keep "the host is changing the times" alive while they actually are. The
  // server lets it lapse after EDIT_WINDOW_MS so an abandoned tab can't lock
  // the poll; this renews it well inside that.
  useEffect(() => {
    const client = createdClientRef.current
    if (!editingId || !client) return
    const timer = setInterval(() => { void setPollEditing(client, editingId, true).catch(() => {}) }, EDIT_HEARTBEAT_MS)
    return () => clearInterval(timer)
  }, [editingId])

  async function startEditing() {
    const client = createdClientRef.current
    if (!createdId || !client) return
    setEditError(null)
    try {
      // Refused server-side once anyone has answered, with a sentence to show.
      await setPollEditing(client, createdId, true)
    } catch (e) {
      setEditError(messageOf(e))
      return
    }
    beforeEditRef.current = { title, timezone, view, slots, location, theme, bookingMode, validityDays, notifyOnResponse }
    setEditingId(createdId)
    setError(null)
    setPhase('edit')
  }

  function cancelEditing() {
    const client = createdClientRef.current
    const was = beforeEditRef.current
    if (was) {
      setTitle(was.title); setTimezone(was.timezone); setView(was.view); setSlots(was.slots)
      setLocation(was.location); setTheme(was.theme); setBookingMode(was.bookingMode)
      setValidityDays(was.validityDays); setNotifyOnResponse(was.notifyOnResponse)
    }
    // Best-effort: if this fails the notice lapses on its own within the window.
    if (client && editingId) void setPollEditing(client, editingId, false).catch(() => {})
    setEditingId(null)
    setError(null)
    setPhase('done')
  }

  async function doUpdate() {
    const client = createdClientRef.current
    if (!client || !editingId) return
    setPhase('creating')
    try {
      const d = draft(null)
      await updatePollDraft(client, editingId, {
        title: d.title, timezone: d.timezone, mode: d.mode, slots: d.slots, theme: d.theme,
        location: d.location, booking_mode: d.booking_mode, expires_at: d.expires_at,
      })
      if (notifyOnResponse !== beforeEditRef.current?.notifyOnResponse) {
        try { await apiSetNotify(client, editingId, notifyOnResponse && !bookingMode) } catch { /* the times are saved */ }
      }
      setEditingId(null)
      setPhase('done')
    } catch (e) {
      setError(messageOf(e))
      setPhase('edit')
    }
  }

  // "Run again": fill the form from an earlier poll. From "Your polls" above
  // the form, or from the poll's own page (?again=<id>).
  const [againFrom, setAgainFrom] = useState<string | null>(null)
  const formRef = useRef<HTMLDivElement>(null)
  function runAgain(poll: Poll) {
    const next = againSlots(poll, () => shortId(6))
    setTitle(poll.title)
    setLocation(poll.location ?? '')
    setStart({ title: poll.title, location: poll.location ?? '', slots: next })
    setTimezone(poll.timezone)
    setView(poll.mode === 'days' ? 'days' : slotViewDefault === 'calendar' ? 'calendar' : 'form')
    setSlots(next)
    if (next.length) setCalFocus({ day: [...next].sort((a, b) => a.start.localeCompare(b.start))[0].start.slice(0, 10) })
    setTheme(poll.theme)
    setBookingMode(!!poll.booking_mode)
    setNotifyOnResponse(!!poll.notify_on_response)
    const days = againValidity(poll, VALIDITY.map((v) => v.days))
    if (days) setValidityDays(days)
    if (poll.branding?.source === 'guest' && poll.branding.name) setBrandName(poll.branding.name)
    setError(null)
    setAgainFrom(poll.title)
    requestAnimationFrame(() => {
      const el = formRef.current
      if (!el) return
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      window.scrollTo({
        top: Math.max(0, window.scrollY + el.getBoundingClientRect().top - stickyBarHeight() - 12),
        behavior: reduced ? 'auto' : 'smooth',
      })
    })
  }
  const againStarted = useRef(false)
  useEffect(() => {
    if (againStarted.current) return
    againStarted.current = true
    const params = new URLSearchParams(window.location.search)
    const from = params.get(AGAIN_PARAM)
    if (!from) return
    params.delete(AGAIN_PARAM)
    const rest = params.toString()
    window.history.replaceState(window.history.state, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash)
    getPollResilient(from)
      .then((poll) => { if (poll) runAgain(poll); else setError(getT()('create.again_failed')) })
      .catch(() => setError(getT()('create.again_failed')))
    // Read once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // `client` must be signed in as `hostUserId` (suite client for any Universal
  // ID user, app OTP client for guests) — RLS gates the insert and logo upload.
  async function doCreate(client: typeof suiteClient, hostUserId: string, hostEmail: string) {
    setPhase('creating')
    try {
      let logoUrl: string | null = null
      // A per-poll logo file is uploaded by guests, and by logged-in hosts who
      // are overriding their account logo for this poll. A logged-in host who
      // isn't overriding just carries their account logo URL — no upload.
      if (logoFile) logoUrl = await uploadPollLogo(client, hostUserId, logoFile)
      const pollDraft = draft(buildBranding(logoUrl))
      // Every guest-hosted poll gets a private admin link, once the server
      // takes them. Only the hash is sent; the token itself is shown to the
      // host on the next screen and kept on this device.
      const adminToken = adminOk && !suiteLoggedIn ? newAdminToken() : null
      const adminHash = adminToken ? await hashAdminToken(adminToken) : null
      // Known before the poll is made, so its link is kept the moment it exists.
      const keepFor = adminToken ? await deviceOwnerKnown() : null
      const poll = freeGated
        ? await createPollGated(client, pollDraft, hostEmail)
        : await createPoll(client, pollDraft, hostUserId, hostEmail, adminHash)
      if (adminToken) rememberAdminToken(poll.id, adminToken, keepFor)
      setCreatedAdminToken(adminToken)
      // The gated create RPC doesn't take a location, so set it as a follow-up
      // (the direct insert above already carries it). Non-fatal — the poll is
      // already created.
      if (freeGated && pollDraft.location) {
        try { await apiSetLocation(client, poll.id, pollDraft.location) } catch { /* poll still created */ }
      }
      // And the host's language, for the emails the server sends them.
      if (freeGated) {
        try { await setPollLanguage(client, poll.id) } catch { /* emails fall back to English */ }
      }
      // Likewise booking mode: the gated RPC predates the column, so the free
      // tier gets it as a follow-up. Failing here would leave the host with an
      // ordinary poll rather than a booking page — a difference they would
      // notice on the very next screen — so unlike the others it is reported.
      if (freeGated && pollDraft.booking_mode) {
        await apiSetBookingMode(client, poll.id, true)
      }
      // Response alerts are a follow-up update (keeps the create RPC/insert
      // untouched); non-fatal, since the poll itself is already created.
      if (notifyOnResponse && !bookingMode) {
        try { await apiSetNotify(client, poll.id, true) } catch { /* poll still created */ }
      }
      createdClientRef.current = client
      setCreatedId(poll.id)
      setCreatedReplyBy(replyBySupported(poll) ? poll.reply_by ?? null : undefined)
      setPhase('done')
    } catch (e) {
      setError(messageOf(e))
      setPhase('edit')
    } finally {
      // A free create spends a place (or was refused for want of one): either
      // way the count shown next time has changed or needs confirming.
      if (freeGated) refreshAllowance()
    }
  }

  async function onPrimary() {
    setError(null)
    const v = validateDraft()
    if (v) { setError(v); return }

    // Changing the times on a poll that is already live: the host created it
    // moments ago, so there is no code step and nothing new to create.
    if (editingId) { await doUpdate(); return }

    // Any Universal ID session (free, pro, enterprise): skip OTP — the suite
    // session is already authenticated.
    if (suiteLoggedIn && suiteUser) {
      await doCreate(suiteClient, suiteUser.id, suiteUser.email ?? '')
      return
    }

    if (!SUPABASE_CONFIGURED) {
      setError(t('create.err_backend'))
      return
    }
    // Returning guest with a live session → create straight away.
    const u = await currentUser()
    if (u && u.email && (verified || u.email === email)) {
      await doCreate(supabase, u.id, u.email)
      return
    }
    // No email given, and the server takes admin links: an anonymous session
    // hosts the poll and the private admin link is the way back to it. A guest
    // who already has one (an earlier poll, or an admin link opened here)
    // keeps it, so all their polls stay listed together on this device.
    if (emailOptional && !email.trim()) {
      setPhase('creating')
      try {
        const uid = u && !u.email ? u.id : await startGuestSession()
        await doCreate(supabase, uid, '')
      } catch (e) {
        setError(messageOf(e))
        setPhase('edit')
      }
      return
    }
    // Otherwise send a one-time code to the host's email.
    setPhase('sending')
    try {
      await sendHostCode(email)
      setPhase('code')
    } catch (e) {
      setError(messageOf(e))
      setPhase('edit')
    }
  }

  async function onVerify() {
    setError(null)
    if (!code.trim()) { setError(t('create.err_code')); return }
    setPhase('creating')
    try {
      const uid = await verifyHostCode(email, code)
      await doCreate(supabase, uid, email)
    } catch (e) {
      setError(messageOf(e))
      setPhase('code')
    }
  }

  if (phase === 'done' && createdId) {
    return (
      <CreatedPanel
        pollBase={pollBase} id={createdId} theme={theme}
        poll={{ title, timezone, mode, slots, location: location.trim() || null, booking_mode: bookingMode }}
        onEditTimes={createdClientRef.current ? startEditing : undefined}
        editError={editError}
        adminUrl={createdAdminToken ? adminLink(pollBase, createdId, createdAdminToken) : null}
        hasEmail={verified || !!email.trim()}
        replyBy={createdReplyBy !== undefined && !bookingMode && createdClientRef.current ? (
          <ReplyBy
            client={createdClientRef.current} pollId={createdId} timezone={timezone}
            value={createdReplyBy} onChange={setCreatedReplyBy}
          />
        ) : null}
      />
    )
  }

  return (
    <div
      data-theme={themeAttr(theme)}
      style={themeVars(theme, colorMode)}
      className={`${CONTAINER_CREATE} py-8 sm:py-12`}
    >
      {diag && (
        <pre className="mb-4 overflow-auto rounded-lg bg-slate-900 p-3 text-left text-[11px] leading-relaxed text-green-300">
          {JSON.stringify({
            prod_cookieSSO: import.meta.env.PROD,
            userLoading,
            suiteUser: suiteUser?.email ?? null,
            orgLoading,
            orgsCount: orgs.length,
            activeOrg: org ? { id: org.id, name: org.name } : null,
            subLoading,
            subTier: subscription?.tier ?? null,
            subStatus: subscription?.status ?? null,
            enterprise,
            rawProbe: diagRaw,
          }, null, 2)}
        </pre>
      )}

      {/* Your existing polls, above the form — a poll id is ten random
          characters, so a host coming back to the site has no other way to
          reach one they didn't keep the link to. It renders nothing at all
          until it has polls to show, so the create form stays at the top of
          the page for everybody making their first one. */}
      <MyPolls
        // A list per account: nothing of the last one's stays on the screen.
        key={suiteUser?.id ?? 'none'}
        pollBase={pollBase}
        suiteClient={suiteLoggedIn && suiteTwoStep === 'clear' ? suiteClient : null}
        // Any guest session on this device, with an email or without one —
        // an admin-link host's polls are listed here too.
        otpClient={guestUser ? supabase : null}
        // Deleting a poll frees its place in the allowance straight away, so
        // the count and the "used all" banner below are re-read.
        onDeleted={refreshAllowance}
        onRunAgain={editingId ? undefined : runAgain}
      />

      <div ref={formRef}>
        {againFrom !== null && !editingId && (
          <div role="status" className="mb-4 flex items-start gap-3 rounded-2xl bg-white dark:bg-slate-900 px-5 py-4 text-sm text-slate-700 dark:text-slate-300 ring-1 ring-slate-200 dark:ring-slate-800">
            <p className="min-w-0 flex-1 break-words">{t('create.again_note', { title: againFrom })}</p>
            <button
              type="button"
              onClick={() => setAgainFrom(null)}
              aria-label={t('common.close')}
              className="-my-1 -mr-2 grid h-7 w-7 shrink-0 place-items-center text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>
        )}
      </div>

      {editingId && (
        <div role="status" className="mb-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 px-5 py-4 text-sm text-amber-900 dark:text-amber-200 ring-1 ring-amber-200 dark:ring-amber-900">
          <p className="font-semibold">{t('create.editing_title')}</p>
          <p className="mt-1">
            {t('create.editing_body')}
          </p>
          <button
            type="button"
            onClick={cancelEditing}
            className="mt-2 font-medium underline underline-offset-2 hover:text-amber-950 dark:hover:text-amber-100"
          >
            {t('create.editing_cancel')}
          </button>
        </div>
      )}

      {/* ONE column at every width, in the order the poll is actually built:
          title → where → availability → options → who you are and create.
          Until 2026-08-30 this was a two-column grid from lg up (fields left,
          picker right), which is why the blocks below still read as "left" and
          "right" in places. The phone already had this order — the grid just
          stacked in DOM order — so the two now agree, and the availability
          picker is WIDER here than it was in its own column. */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 shadow-sm ring-1 ring-slate-200 dark:ring-slate-800 p-5 sm:p-7 pop-in">
        {/* The page's masthead — app mark + tagline, centred over the left
            column rather than a full-width hero above the card, so the form
            starts at the top of the viewport and the calendar sits alongside
            it. */}
        <div className="mb-6 lg:mb-8 text-center">
          {/* The app's mark, and beside it the host's own — so a signed-in host
              can see whose brand this poll will carry without opening the
              Branding box. `icon_url` is the 1:1 square mark (`logo_url` is the
              wide one), which is what belongs next to a 24px app tile; an org
              that only has the wide logo falls back to it, sized by HEIGHT so
              it keeps its aspect instead of being squashed into a square. */}
          <div className="flex items-center justify-center gap-2.5">
            <ProductLogo />
            {mastheadMark && (
              <>
                <span aria-hidden="true" className="h-5 w-px bg-slate-200 dark:bg-slate-700" />
                <img
                  src={mastheadMark}
                  alt={brandName || org?.name ? t('create.logo_alt', { name: brandName || org?.name || '' }) : t('create.logo_alt_yours')}
                  className="h-6 max-w-[120px] rounded-md object-contain"
                />
              </>
            )}
          </div>
          <h1 className="mt-2 text-2xl font-extrabold leading-tight text-slate-900 dark:text-slate-100">
            {t('create.headline_line1')}<br />
            <span className="text-orange-600 dark:text-orange-400">{t('create.headline_line2')}</span>
          </h1>
          {/* The whole idea in one line, for someone who has never used a
              date poll — and the answer to "do I have to sign up?" before
              they wonder. True for both sides: guests answer with just a
              name, and the host confirms an email with a code, not an
              account. Hidden while editing a live poll: that host knows. */}
          {!editingId && (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {t('create.intro')}
            </p>
          )}
        </div>

        {/* What and where */}
        <div>
        {/* Title */}
        <label className="block">
          <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{t('create.title_label')}</span>
          <input
            type="text"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('create.title_placeholder')}
            className="mt-1.5 w-full h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] outline-none"
          />
        </label>

        {/* Location / meeting link (whole-event, optional) — held back until the
            poll has a title, so the first thing on an empty page is the one
            field that has to be filled in. It fades in on the first keystroke
            (`pop-in`, the card's own entrance) rather than appearing hard. */}
        {title.trim() !== '' && (
        <div className="mt-6 pop-in">
          <label className="block">
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{t('create.location_label')} <span className="font-normal text-slate-500 dark:text-slate-400">{t('create.optional')}</span></span>
            <input
              type="text"
              value={location}
              maxLength={500}
              onChange={(e) => setLocation(e.target.value)}
              placeholder={t('create.location_placeholder')}
              className="mt-1.5 w-full h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] outline-none"
            />
          </label>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('create.location_hint')}</p>
        </div>
        )}
        </div>

        {/* Availability (slots) */}
        <div ref={availabilityRef} className="mt-6">
          {/* "Times to offer", not "Availability": a newcomer couldn't tell
              whether that meant their own diary or their guests'. */}
          <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{t('create.times_heading')}</span>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {view === null ? (
              <>{t('create.times_hint_none')}</>
            ) : mode === 'days' ? (
              <>{t('create.times_hint_days')}</>
            ) : (
              /* The whole of what a host needs to know about the timezone: what
                 the clock says where the poll's times will land, and a way to
                 change it. It used to spell out the abbreviation, the IANA name
                 and where the setting lived; the time itself is the check that
                 actually catches a wrong zone. */
              <TimezoneLine timezone={timezone} onChange={() => setSettingsSection('timezone')} />
            )}
          </p>
          <div ref={pickerRef} className="mt-3">
            <SlotPicker
              view={view}
              onViewChange={changeView}
              slots={slots}
              onChange={setSlots}
              timezone={timezone}
              busyByDay={busyByDay}
              busySyncing={anyConnected && calSyncing > 0}
              onWeekChange={onWeekChange}
              focus={calFocus}
            />
          </div>

          {/* Fill the poll in from the host's own free time — in the calendar
              view, where the result lands in the grid beside the shading it was
              picked from, and only with a calendar connected, since free space
              is the whole input. */}
          {view === 'calendar' && anyConnected && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 ring-1 ring-slate-200 dark:ring-slate-700 px-3 py-2.5">
              <span className="flex-1 min-w-[16rem] text-xs text-slate-600 dark:text-slate-300">
                <span className="font-medium text-slate-700 dark:text-slate-300">{t('create.suggest_question')}</span>{' '}
                {t.plural('create.suggest_intro', SUGGEST_COUNT, { from: clockAt(10), to: clockAt(16), zone: tzAbbrev(timezone) })}
              </span>
              <button
                type="button"
                onClick={suggestTimes}
                disabled={suggesting}
                className="u-btn u-btn--sm"
              >
                {suggesting ? t('create.suggest_finding') : t.plural('create.suggest_button', SUGGEST_COUNT)}
              </button>
              {suggestNote && (
                <span className="basis-full text-[11px] text-slate-500 dark:text-slate-400">{suggestNote}</span>
              )}
            </div>
          )}
          {/* The outcome again for a screen reader — a live region that's always
              mounted, since text appearing inside a freshly-inserted node isn't
              reliably announced. */}
          <span aria-live="polite" className="sr-only">
            {suggesting ? t('create.suggest_finding_sr') : suggestNote ?? ''}
          </span>

          {/* Where a calendar is connected in passing — beside the grid the
              shading lands in. This poll's options offers the same buttons for a host
              who would rather go and look for them (and for one who has
              dismissed this prompt). Shown while ANY configured provider is
              unlinked, so adding a second calendar to a first one lives here
              too, and only until the host says "don't show again". */}
          {view === 'calendar' && hasSession && calStatus && anyConnectable && !calPromptHidden && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 ring-1 ring-slate-200 dark:ring-slate-700 px-3 py-2.5">
              <span className="text-xs text-slate-600 dark:text-slate-300">
                {anyConnected ? (
                  <>{t.rich('create.cal_prompt_other', { lead: <span className="font-medium text-slate-700 dark:text-slate-300">{t('create.cal_other_lead')}</span> })}</>
                ) : (
                  <>{t.rich('create.cal_prompt_connect', { lead: <span className="font-medium text-slate-700 dark:text-slate-300">{t('create.cal_busy_lead')}</span> })}</>
                )}
              </span>
              <span className="flex flex-wrap items-center gap-2">
                {connectable.google && (
                  <button
                    type="button"
                    onClick={() => connectCalendar('google')}
                    className="u-btn u-btn--sm"
                  >
                    {t('create.connect_google')}
                  </button>
                )}
                {connectable.microsoft && (
                  <button
                    type="button"
                    onClick={() => connectCalendar('microsoft')}
                    className="u-btn u-btn--sm"
                  >
                    {t('create.connect_outlook')}
                  </button>
                )}
                {/* Beside the Connect buttons, and quieter than them: "no"
                    should be one click, but it is not the offer being made. */}
                <button
                  type="button"
                  onClick={hideCalPrompt}
                  className="px-1 text-xs text-slate-500 dark:text-slate-400 underline underline-offset-2 hover:text-slate-700 dark:hover:text-slate-300"
                >
                  {t('create.dont_show_again')}
                </button>
              </span>
              <span className="basis-full text-[11px] text-slate-500 dark:text-slate-400">
                {phoneApp() ? t('create.cal_later_phone') : t('create.cal_later_web')}
              </span>
            </div>
          )}
          {/* Guest (no session yet) variant: tokens key off a signed-in uid,
              so the same email OTP the create step runs happens here first —
              verify, and the connect buttons above take this prompt's place. */}
          {view === 'calendar' && !hasSession && !calPromptHidden && (calProviders?.google || calProviders?.microsoft) && (
            <div className="mt-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 ring-1 ring-slate-200 dark:ring-slate-700 px-3 py-2.5">
              <span className="block text-xs text-slate-600 dark:text-slate-300">
                {t.rich('create.cal_prompt_guest', { lead: <span className="font-medium text-slate-700 dark:text-slate-300">{t('create.cal_busy_lead')}</span> })}
              </span>
              {calAuthPhase === 'code' || calAuthPhase === 'verifying' ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={calCode}
                    onChange={(e) => setCalCode(e.target.value)}
                    placeholder="123456"
                    className="h-9 w-28 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 text-xs tracking-widest text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] outline-none"
                  />
                  <button
                    type="button"
                    onClick={calVerifyCode}
                    disabled={calAuthPhase === 'verifying'}
                    className="u-btn u-btn--sm"
                  >
                    {calAuthPhase === 'verifying' ? t('create.verifying') : t('create.verify')}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setCalAuthPhase('idle'); setCalCode('') }}
                    className="text-xs text-slate-500 dark:text-slate-400 underline underline-offset-2 hover:text-slate-700 dark:hover:text-slate-300"
                  >
                    {t('create.different_email')}
                  </button>
                  <span className="basis-full text-[11px] text-slate-500 dark:text-slate-400">{t('create.code_sent', { email })}</span>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    className="h-9 w-56 max-w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 text-xs text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] outline-none"
                  />
                  <button
                    type="button"
                    onClick={calSendCode}
                    disabled={calAuthPhase === 'sending'}
                    className="u-btn u-btn--sm"
                  >
                    {calAuthPhase === 'sending' ? t('create.sending') : t('create.email_me_code')}
                  </button>
                  {/* Same offer, same way out — a guest who does not want their
                      calendar read should not have to verify an email to say
                      so. */}
                  <button
                    type="button"
                    onClick={hideCalPrompt}
                    className="px-1 text-xs text-slate-500 dark:text-slate-400 underline underline-offset-2 hover:text-slate-700 dark:hover:text-slate-300"
                  >
                    {t('create.dont_show_again')}
                  </button>
                </div>
              )}
            </div>
          )}
          {view === 'calendar' && calError && (
            <p className="mt-2 text-xs text-red-600 dark:text-red-400">{calError}</p>
          )}
        </div>

        {/* Options + identity/create */}
        <div>
        {/* What the settings currently say, on the page the host is about to
            press Create on. Deliberately NOT controls — the options live in
            Profile → Tune this app and nowhere else now — but this poll is about
            to be created with them, and "Booking page" in particular changes
            what the link does, so it cannot be silent. */}
        <div className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-100 dark:border-slate-800 pt-4 text-xs text-slate-500 dark:text-slate-400">
          {bookingMode && (
            <Chip size="sm">{t('create.booking_chip')}</Chip>
          )}
          <span>
            {VALIDITY.some((v) => v.days === validityDays) && validityDays != null
              ? t('create.link_valid', { period: t.plural('common.days', validityDays) })
              : t('create.link_valid_while')}
            {!bookingMode && <> · {notifyOnResponse ? t('create.alerts_on') : t('create.alerts_off')}</>}
            {mode === 'times' && <> · {timezone}</>}
          </span>
          <button
            type="button"
            onClick={() => setSettingsSection('general')}
            className="-my-1.5 py-1.5 font-medium text-[var(--accent-strong)] underline underline-offset-2 hover:no-underline dark:text-[var(--accent-text)]"
          >
            {t('create.change_these')}
          </button>
        </div>

        {/* The options themselves. Until 2026-09-11 this was a "More options"
            fold on this card; it is a dialog now, opened from the navbar's
            Profile → Tune this app, so the create form is the poll and nothing
            else. `SettingsDialog` renders fixed, so it sits here in the tree
            (inheriting the theme variables) without occupying the layout. */}
        {settingsSection !== null && (
          <SettingsDialog
            back={t('settings.back_new_poll')}
            title={t('settings.title')}
            description={t('settings.description')}
            onClose={() => setSettingsSection(null)}
          >
            <div className="grid gap-5 sm:grid-cols-2">
              {/* Just the two of us — a booking page rather than a poll. First in
                  the list because it changes what every other option means. */}
              <div className="sm:col-span-2">
                <label
                  className={`flex items-start gap-2.5 cursor-pointer rounded-xl p-3 ring-1 transition ${
                    bookingMode ? 'bg-[var(--accent-softer)] ring-[var(--accent)]' : 'bg-white dark:bg-slate-900 ring-slate-200 dark:ring-slate-700 hover:ring-slate-300 dark:hover:ring-slate-600'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={bookingMode}
                    onChange={(e) => setBookingMode(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-[var(--accent)] focus:ring-[var(--accent)]"
                  />
                  <span className="text-sm text-slate-700 dark:text-slate-300">
                    {t.rich('settings.booking_label', { lead: <span className="font-semibold text-slate-900 dark:text-slate-100">{t('settings.booking_lead')}</span> })}
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      {bookingMode
                        ? t('settings.booking_on')
                        : t('settings.booking_off')}
                    </span>
                  </span>
                </label>
              </div>

              {/* Validity */}
              <div>
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{t('settings.validity_label')}</span>
                <select
                  value={String(validityDays)}
                  onChange={(e) => setValidityDays(e.target.value === 'null' ? null : Number(e.target.value))}
                  className="mt-2 w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 px-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] outline-none"
                >
                  {VALIDITY.map((v) => (
                    <option key={v.days} value={String(v.days)}>{t.plural('common.days', v.days)}</option>
                  ))}
                </select>
                <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
                  {t.plural('settings.validity_hint', PURGE_GRACE_DAYS)}
                </span>
              </div>

              {/* Response alerts. Not offered on a booking page: the booking
                  email to the host is unconditional there, so the checkbox
                  could only ever promise something already happening. */}
              {!bookingMode && (
              <div className="sm:col-span-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyOnResponse}
                    onChange={(e) => setNotifyOnResponse(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-[var(--accent)] focus:ring-[var(--accent)]"
                  />
                  <span className="text-sm text-slate-700 dark:text-slate-300">
                    {t('settings.alerts_label')}
                    {(() => {
                      const to = suiteLoggedIn ? (suiteUser?.email ?? '') : email.trim()
                      if (suiteLoggedIn) {
                        return <span className="block text-xs text-slate-500 dark:text-slate-400">{t.rich('settings.alerts_signed_in', { email: <span className="font-medium">{to}</span> })}</span>
                      }
                      if (to && verified) {
                        return <span className="block text-xs text-slate-500 dark:text-slate-400">{t.rich('settings.alerts_verified', { email: <span className="font-medium">{to}</span> })}</span>
                      }
                      if (emailOptional) {
                        return <span className="block text-xs text-slate-500 dark:text-slate-400">{t('settings.alerts_optional')}</span>
                      }
                      return <span className="block text-xs text-slate-500 dark:text-slate-400">{t('settings.alerts_confirm')}</span>
                    })()}
                  </span>
                </label>
              </div>
              )}

              {/* Host calendar (free/busy overlay) — only offered once the
                  host has a session (the tokens key off their uid) and at
                  least one provider OAuth app is configured server-side. */}
              {hasSession && anyConfigured && calStatus && (
                <div className="sm:col-span-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{t('settings.calendar_label')}</span>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {t.rich('settings.calendar_body', {
                      calendar: <span className="font-medium">{t('settings.calendar_view')}</span>,
                      outlook: <span className="font-medium">Outlook / Microsoft 365</span>,
                      google: <span className="font-medium">Google Calendar</span>,
                    })}
                  </p>
                  {/* What is connected, how to undo it — and, since the prompt
                      beside the grid can be dismissed for good, how to connect
                      one from here. Settings is the place a host goes looking
                      for a setting they have turned off, so the offer has to
                      survive the dismissal that sent them here. */}
                  <div className="mt-2 flex flex-col gap-2">
                    {calStatus.google.connected && (
                      <CalendarProviderRow
                        label="Google Calendar"
                        email={calStatus.google.email}
                        titlesOffer={!calStatus.google.detailed && calStatus.google.ceiling.detailed}
                        onReconnect={() => connectCalendar('google')}
                        onDisconnect={() => disconnectCal('google')}
                      />
                    )}
                    {calStatus.microsoft.connected && (
                      <CalendarProviderRow
                        label="Outlook / Microsoft 365"
                        email={calStatus.microsoft.email}
                        titlesOffer={!calStatus.microsoft.detailed && calStatus.microsoft.ceiling.detailed}
                        onReconnect={() => connectCalendar('microsoft')}
                        onDisconnect={() => disconnectCal('microsoft')}
                      />
                    )}
                    {anyConnectable && (
                      <span className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        {anyConnected ? t('settings.add_another') : t('settings.nothing_connected')}
                        {connectable.google && (
                          <button
                            type="button"
                            onClick={() => connectCalendar('google')}
                            className="u-btn u-btn--sm"
                          >
                            {t('create.connect_google')}
                          </button>
                        )}
                        {connectable.microsoft && (
                          <button
                            type="button"
                            onClick={() => connectCalendar('microsoft')}
                            className="u-btn u-btn--sm"
                          >
                            {t('create.connect_outlook')}
                          </button>
                        )}
                      </span>
                    )}
                    {/* The way back from "Don't show again" — a dismissal you
                        cannot undo is a setting the host has lost. */}
                    {calPromptHidden && anyConnectable && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {t('settings.prompt_hidden')}{' '}
                        <button
                          type="button"
                          onClick={restoreCalPrompt}
                          className="font-medium text-[var(--accent-strong)] dark:text-[var(--accent-text)] underline underline-offset-2 hover:no-underline"
                        >
                          {t('settings.show_again')}
                        </button>
                      </span>
                    )}
                  </div>
                  {calError && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{calError}</p>}
                </div>
              )}

              {/* Timezone (timed polls only) */}
              {mode === 'times' && (
                <div className="sm:col-span-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{t('settings.timezone_label')}</span>
                  <select
                    ref={tzSelectRef}
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="mt-2 w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 px-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] outline-none"
                  >
                    {zones.map((z) => (
                      <option key={z} value={z}>{z}</option>
                    ))}
                  </select>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {t.rich('settings.timezone_hint', { time: <span className="font-medium text-slate-600 dark:text-slate-300">{formatTime(new Date(), timezone)}</span> })}
                  </p>
                </div>
              )}

            </div>
          </SettingsDialog>
        )}

        {/* Identity + create */}
        <div className="mt-6 border-t border-slate-100 dark:border-slate-800 pt-5">
          {/* Free-tier hosts hear about the limit only once they come close:
              from 80% of their free active polls a quiet count, and once every
              place is taken — with no purchased tokens to fall back on — the
              banner. Numbers come from free_allowance_status (tunable on the
              backend), never typed in. A host with no company gets neither:
              the RPC has no company to count for, and they are not gated. */}
          {freeGated && subscription && isAtLimit(pollAllowance) && subscription.credits <= 0 && (
            <div data-testid="free-allowance-limit" className="mb-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 ring-1 ring-amber-200 dark:ring-amber-900 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
              <p>{atLimitCopy(pollAllowance)}</p>
              <a href={NEED_MORE_URL} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs underline underline-offset-2 hover:text-amber-950 dark:hover:text-amber-50">
                {t('create.need_more')}
              </a>
            </div>
          )}
          {freeGated && isNearLimit(pollAllowance) && (
            <p data-testid="free-allowance-usage" className="mb-4 text-xs text-slate-500 dark:text-slate-400">
              {nearLimitCopy(pollAllowance)}
            </p>
          )}
          {freeGated && subscription && subscription.credits > 0 && (
            <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
              {t.plural('create.purchased_tokens', subscription.credits)}
            </p>
          )}

          {enterprise ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t.rich('create.creating_as_org', {
                name: <span className="font-medium text-slate-900 dark:text-slate-100">{org?.name ?? suiteUser?.email}</span>,
                email: org?.name && suiteUser?.email ? <span className="text-slate-500 dark:text-slate-400"> ({suiteUser.email})</span> : null,
              })}
            </p>
          ) : suiteLoggedIn ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t.rich('create.creating_as', { name: <span className="font-medium text-slate-900 dark:text-slate-100">{suiteUser?.email}</span> })}
            </p>
          ) : verified ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t.rich('create.signed_in_as', { email: <span className="font-medium text-slate-900 dark:text-slate-100">{email}</span> })}{' '}
              <button
                type="button"
                onClick={async () => { await signOut(); setVerified(false); setEmail('') }}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 underline underline-offset-2"
              >
                {t('create.not_you')}
              </button>
            </p>
          ) : (
            <label className="block">
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {t('create.your_email')}{emailOptional && <span className="font-normal text-slate-500 dark:text-slate-400"> {t('create.optional')}</span>}
              </span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                disabled={phase === 'code'}
                className="mt-1.5 w-full h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] outline-none disabled:bg-slate-50 dark:disabled:bg-slate-800/60"
              />
              {emailOptional ? (
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {bookingMode
                    ? t('create.email_hint_booking')
                    : notifyOnResponse
                      ? t('create.email_hint_alerts')
                      : t('create.email_hint_optional')}
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {notifyOnResponse
                    ? t('create.email_note_alerts')
                    : phoneApp() ? t('create.email_note_phone') : t('create.email_note_web')}
                </p>
              )}
            </label>
          )}

          {phase === 'code' && (
            <div className="mt-4 rounded-lg bg-[var(--accent-softer)] p-4">
              <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                {t('create.code_label', { email })}
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  className="mt-1.5 w-full h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 tracking-widest text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] outline-none"
                />
              </label>
              <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                {notifyOnResponse
                  ? t('create.code_note_alerts')
                  : t('create.code_note')}
              </p>
              <button
                type="button"
                onClick={() => { setPhase('edit'); setCode('') }}
                className="mt-2 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 underline underline-offset-2"
              >
                {t('create.use_different_email')}
              </button>
            </div>
          )}

          {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}

          <button
            type="button"
            onClick={phase === 'code' ? onVerify : onPrimary}
            disabled={phase === 'sending' || phase === 'creating'}
            className="u-btn u-btn--primary mt-4 w-full"
          >
            {phase === 'sending' && t('create.btn_sending')}
            {phase === 'creating' && (editingId ? t('create.btn_saving') : t('create.btn_creating'))}
            {phase === 'code' && t('create.btn_verify_create')}
            {phase === 'edit' && (editingId ? t('create.btn_save') : t('create.btn_create'))}
          </button>
        </div>
        </div>
      </div>

      {/* Branding box — a separate card beneath the create-poll form. Guests
          fill it in by hand; a logged-in host's account branding ("My Company")
          imports automatically and shows here read-only until they choose to
          override it for this one poll. */}
      <div className="mt-4 rounded-2xl bg-white dark:bg-slate-900 shadow-sm ring-1 ring-slate-200 dark:ring-slate-800 p-5 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowBranding((s) => !s)}
              aria-expanded={showBranding}
              aria-controls={brandingId}
              className="group flex items-start gap-2 text-left"
            >
              <svg viewBox="0 0 12 12" className={`mt-1 w-3 h-3 shrink-0 text-slate-400 transition-transform ${showBranding ? 'rotate-90' : ''}`} aria-hidden="true">
                <path d="M4 2 L8 6 L4 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>
                <span className="block text-sm font-semibold text-slate-800 dark:text-slate-200 group-hover:text-[var(--accent-strong)] dark:group-hover:text-[var(--accent-text)]">{t('create.branding')}</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {suiteLoggedIn
                    ? t('create.branding_imported')
                    : t('create.branding_guest')}
                </span>
              </span>
            </button>
            {/* Not in the phone app: it has no sign-in at all (store-listings
                README §7), and a colour and logo can still be added by hand. */}
            {!suiteLoggedIn && !phoneApp() && (
              <>
                <button type="button" onClick={() => setSignInOpen(true)} className="text-xs font-medium text-[var(--accent-strong)] dark:text-[var(--accent-text)] hover:underline whitespace-nowrap">
                  {t('create.sign_in_branding')}
                </button>
                <SignInDialog open={signInOpen} onClose={() => setSignInOpen(false)} />
              </>
            )}
          </div>

          {/* Logged-in, not overriding: what the poll will carry, read-only. */}
          {showBranding && suiteLoggedIn && !brandOverride && (
            <div id={brandingId} className="mt-4 flex flex-wrap items-center gap-4">
              {(orgBranding.logo_url || orgBranding.icon_url) && (
                <img
                  src={orgBranding.logo_url ?? orgBranding.icon_url ?? ''}
                  alt={org?.name ?? t('create.account_logo')}
                  className="h-10 max-w-[160px] rounded object-contain ring-1 ring-slate-200 dark:ring-slate-700 bg-white dark:bg-slate-900"
                />
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{org?.name ?? t('create.your_account')}</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <span
                    className="inline-block h-3 w-3 rounded-full ring-1 ring-slate-300 dark:ring-slate-600"
                    style={{ backgroundColor: hexOfTheme(theme) ?? undefined }}
                    aria-hidden="true"
                  />
                  {orgBranding.brand_color ? t('create.account_colour') : t('create.default_colour')}
                </p>
              </div>
              <button
                type="button"
                onClick={startBrandOverride}
                className="u-btn u-btn--sm ml-auto"
              >
                {t('create.customise')}
              </button>
            </div>
          )}

          {showBranding && !(suiteLoggedIn && !brandOverride) && (
          <div id={brandingId} ref={brandEditorRevealRef} className="mt-4 grid gap-5 sm:grid-cols-2">
            {/* Booking-page colour */}
            <div className="sm:col-span-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{t('create.booking_colour')}</span>
              <div className="mt-2 flex items-center gap-2">
                {THEMES.map((th) => (
                  <button
                    key={th.name}
                    type="button"
                    onClick={() => setTheme(th.name)}
                    aria-label={t(`create.colour_${th.name}`)}
                    aria-pressed={theme === th.name}
                    title={t(`create.colour_${th.name}`)}
                    className={`h-8 w-8 rounded-full ring-2 ring-offset-2 dark:ring-offset-slate-900 transition ${theme === th.name ? 'ring-slate-900 dark:ring-slate-100' : 'ring-transparent hover:ring-slate-300 dark:hover:ring-slate-600'}`}
                    style={{ backgroundColor: th.swatch }}
                  />
                ))}
                {/* Custom colour: shows the chosen hex when active, else a + */}
                <button
                  type="button"
                  onClick={() => colorRef.current?.click()}
                  aria-label={t('create.custom_colour')}
                  aria-pressed={isHexTheme(theme)}
                  title={t('create.custom_colour')}
                  className={`grid h-8 w-8 place-items-center rounded-full transition ${isHexTheme(theme) ? 'ring-2 ring-offset-2 dark:ring-offset-slate-900 ring-slate-900 dark:ring-slate-100 text-white' : 'border-2 border-dashed border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-slate-400 dark:hover:border-slate-500'}`}
                  style={isHexTheme(theme) ? { backgroundColor: theme } : undefined}
                >
                  {!isHexTheme(theme) && (
                    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="M8 3 V13 M3 8 H13" />
                    </svg>
                  )}
                </button>
                <input
                  ref={colorRef}
                  type="color"
                  value={isHexTheme(theme) ? theme : '#7c3aed'}
                  onChange={(e) => setTheme(e.target.value)}
                  className="sr-only"
                  aria-hidden="true"
                  tabIndex={-1}
                />
              </div>
            </div>

            {/* Brand name */}
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{t('create.brand_name')}</span>
              <input
                type="text"
                value={brandName}
                maxLength={80}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder={t('create.brand_placeholder')}
                className="mt-1 w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-sm text-slate-900 dark:text-slate-100 focus:border-[var(--accent)] outline-none"
              />
            </label>

            {/* Logo */}
            <div>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{t('create.logo')}</span>
              <div className="mt-1 flex items-center gap-3">
                {shownLogo && (
                  <img src={shownLogo} alt={t('create.logo_preview')} className="h-10 w-10 rounded object-contain ring-1 ring-slate-200 dark:ring-slate-700 bg-white dark:bg-slate-900" />
                )}
                <button
                  type="button"
                  onClick={logoPicker.open}
                  className="u-btn u-btn--sm"
                >
                  {shownLogo ? t('create.logo_change') : t('create.logo_upload')}
                </button>
                {/* `hidden`, not `sr-only`: out of the label it had no
                    accessible name, and the button above is the control. */}
                <input {...logoPicker.inputProps} className="hidden" />
                {shownLogo && (
                  <button
                    type="button"
                    onClick={() => { onPickLogo(null); setDropOrgLogo(true) }}
                    className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 underline underline-offset-2"
                  >
                    {t('common.remove')}
                  </button>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{t('create.logo_hint')}</p>
              {logoErr && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{logoErr}</p>}
            </div>

            {/* A way back — overriding is per-poll, so reverting just drops the
                local edits and lets the account branding import again. */}
            {suiteLoggedIn && (
              <div className="sm:col-span-2 border-t border-slate-100 dark:border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setBrandOverride(false)
                    setDropOrgLogo(false)
                    onPickLogo(null)
                    setBrandName('')
                    if (orgBranding.brand_color && isHexTheme(orgBranding.brand_color)) setTheme(orgBranding.brand_color)
                  }}
                  className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 underline underline-offset-2"
                >
                  {t('create.use_account_branding')}
                </button>
              </div>
            )}
          </div>
          )}
      </div>
    </div>
  )
}

/** One CONNECTED calendar: which account, and how to disconnect it. There is
 *  deliberately no disconnected state — connecting happens beside the calendar
 *  grid, and this row is only rendered for a provider that is linked. */
function CalendarProviderRow({
  label, email, titlesOffer, onReconnect, onDisconnect,
}: {
  label: string
  email: string | null
  /** Whether to offer "reconnect to show event names" — true only when this
   *  grant cannot read titles AND a fresh connect could. Both halves matter:
   *  under the server's Google sensitive-scope hold no Google grant can read
   *  titles and no reconnect will change that, so the offer must disappear
   *  rather than nag forever. */
  titlesOffer: boolean
  /** Re-runs the OAuth grant — the only way to widen an old busy-times-only
   *  connection to event names. A RE-connect: the row exists only when the
   *  provider is already linked. */
  onReconnect: () => void
  onDisconnect: () => void
}) {
  const t = useT()
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-700 dark:text-slate-300">
        <span className="font-medium">{label}</span>
        <span className="text-slate-500 dark:text-slate-400">{email ? t('settings.connected_as', { email }) : t('settings.connected')}</span>
        <button
          type="button"
          onClick={onDisconnect}
          className="text-slate-500 dark:text-slate-400 underline underline-offset-2 hover:text-slate-700 dark:hover:text-slate-300"
        >
          {t('settings.disconnect')}
        </button>
      </div>
      {/* ⚠️ An OFFER, not a warning. This connection works — it shades the right
          times — it just cannot read the names, and nothing the host does in
          this app will change that except reconnecting. Mirrors the confirmed
          banner's "Reconnect … to add it" rather than erroring, which is the
          pattern for a grant that is narrower than the current one. */}
      {titlesOffer && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('settings.titles_offer')}{' '}
          <button
            type="button"
            onClick={onReconnect}
            className="font-medium text-slate-600 dark:text-slate-300 underline underline-offset-2 hover:text-slate-800 dark:hover:text-slate-200"
          >
            {t('settings.reconnect_titles')}
          </button>
        </p>
      )}
    </div>
  )
}

function CreatedPanel({ pollBase, id, theme, poll, onEditTimes, editError, adminUrl, hasEmail, replyBy }: {
  pollBase: string; id: string; theme: Theme
  /** The host's private admin link, or null when the poll has none (a
   *  Universal ID host, or a server without admin links yet). */
  adminUrl: string | null
  /** Whether the host also confirmed an email address — changes what losing
   *  the admin link would mean. */
  hasEmail: boolean
  /** The reply-by day, where the server has one. */
  replyBy: ReactNode
  /** "← Change the times" — back to the form, for as long as nobody has
   *  answered. Absent when this screen has no host session to edit with. */
  onEditTimes?: () => void
  /** Why going back was refused (someone has answered), if it was. */
  editError?: string | null
  /** The draft just created, for the plain-text "copy a list for an email"
   *  export — the created poll isn't re-fetched here, and doesn't need to be.
   *  Its `booking_mode` also switches this panel's copy: "share with everyone"
   *  is the wrong instruction for a page that can only be booked once. */
  poll: TextListPoll
}) {
  const t = useT()
  const booking = !!poll.booking_mode
  const colorMode = useThemeStore((s) => s.effective)
  // Not the running origin: inside the iPhone app that is
  // `capacitor://localhost`, and this string is the app's whole output —
  // the link the host copies and sends to everyone. See src/lib/appUrl.ts.
  const url = pollLink(pollBase, id)
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      /* clipboard blocked — the field is selectable as a fallback */
    }
  }
  return (
    <div data-theme={themeAttr(theme)} style={themeVars(theme, colorMode)} className={`${CONTAINER_CREATE} py-12`}>
      {/* A shade narrower than the create card — this one is a headline, a
          link and a copy button, and a short line of text set to the full
          container width reads badly. */}
      <div className="mx-auto max-w-2xl rounded-2xl bg-white dark:bg-slate-900 shadow-sm ring-1 ring-slate-200 dark:ring-slate-800 p-7 text-center pop-in">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-strong)] dark:text-[var(--accent-text)]">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5 L10 17.5 L19 7" />
          </svg>
        </div>
        <h2 className="mt-4 text-xl font-extrabold text-slate-900 dark:text-slate-100">
          {booking ? t('create.live_booking') : t('create.live_poll')}
        </h2>
        <p className="mt-1 text-slate-600 dark:text-slate-300">
          {booking
            ? t('create.live_booking_body')
            : t('create.live_poll_body')}
        </p>
        <div className="mt-5 flex items-stretch gap-2">
          <input
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            className="flex-1 h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60"
          />
          <button
            type="button"
            onClick={copy}
            className="u-btn u-btn--primary"
          >
            {copied ? t('create.copied') : t('common.copy')}
          </button>
        </div>
        <a
          href={url}
          className="mt-4 inline-block text-sm font-medium text-[var(--accent-strong)] dark:text-[var(--accent-text)] hover:underline underline-offset-2"
        >
          {t('create.open_poll')}
        </a>

        {onEditTimes && (
          <div className="mt-3">
            <button
              type="button"
              onClick={onEditTimes}
              className="text-sm font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 underline underline-offset-2"
            >
              {t('create.change_times')}
            </button>
            <p className={`mt-1 text-xs ${editError ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}>
              {editError ?? t('create.change_times_hint')}
            </p>
          </div>
        )}

        {replyBy && <div className="mt-5 border-t border-slate-200 dark:border-slate-700 pt-5">{replyBy}</div>}

        {adminUrl && <AdminLinkBox url={adminUrl} hasEmail={hasEmail} />}

        <div className="mt-6 border-t border-slate-200 dark:border-slate-700 pt-5">
          <CopyAsText poll={poll} url={url} />
        </div>
      </div>
    </div>
  )
}

/** "It's 14:32. You are in Europe/London. Change timezone?"
 *
 *  The clock is the point. A poll's times are written in ONE zone and every
 *  guest reads them converted, so a host who is in the wrong zone here proposes
 *  the wrong times for everyone — and the fastest way to notice is a time that
 *  isn't the time it is. It ticks (every 15 seconds, so it is never more than a
 *  quarter-minute stale) rather than freezing at whatever it said on load.
 *
 *  "Change timezone?" opens this poll's options on the timezone control — the one
 *  shortcut into settings from the page, because this line raises the question
 *  and a line that raises a question should answer it. */
function TimezoneLine({ timezone, onChange }: { timezone: string; onChange: () => void }) {
  const t = useT()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <>
      {t.rich('create.tz_line', {
        time: <span className="font-medium text-slate-700 dark:text-slate-300">{formatTime(now, timezone)}</span>,
        zone: <span className="font-medium text-slate-700 dark:text-slate-300">{timezone}</span>,
      })}{' '}
      <button
        type="button"
        onClick={onChange}
        className="-my-1 py-1 font-medium text-[var(--accent-strong)] dark:text-[var(--accent-text)] underline underline-offset-2 hover:no-underline"
      >
        {t('create.tz_change')}
      </button>
    </>
  )
}

/** How much of the top of the screen the suite navbar is sitting on. The bar is
 *  `position: sticky`, so anything scrolled to the very top of the document is
 *  scrolled UNDERNEATH it — which is the difference between a heading "at the
 *  top of the screen" and a heading nobody can see. Measured rather than
 *  guessed (it is the SDK's markup, and it is taller on a phone), and 0 when
 *  there is no pinned bar to allow for. */
function stickyBarHeight(): number {
  // ⚠️ The <header> is NOT the element doing the pinning — the SDK wraps the bar
  // in a sticky div and leaves the header itself static. Reading the position
  // off the header alone therefore answers 0, and the calendar scrolls a
  // barful too far, hiding the very heading this is here to protect. So walk up
  // from the bar to whichever ancestor is actually pinned.
  let el: HTMLElement | null = document.querySelector('header')
  while (el && el !== document.body) {
    const { position } = window.getComputedStyle(el)
    if (position === 'sticky' || position === 'fixed') return el.getBoundingClientRect().height
    el = el.parentElement
  }
  return 0
}

/** A clock time of day ("10:00", or "10:00 AM" in US English) in the app's
 *  language, for the fixed 10–4 window "Suggest times" searches. */
function clockAt(hour: number): string {
  return formatTime(new Date(Date.UTC(2000, 0, 3, hour)), 'UTC')
}

function messageOf(e: unknown): string {
  const t = getT()
  if (e && typeof e === 'object' && 'message' in e) {
    const msg = String((e as { message: unknown }).message)
    if (msg.includes('free_poll_limit'))
      return t('create.err_free_limit')
    if (msg.includes('token_in_use:')) {
      const what = msg.split('token_in_use:')[1]?.trim()
      return what ? t('create.err_free_limit_held', { what }) : t('create.err_free_limit')
    }
    if (msg.includes('no_credits'))
      return t('create.err_free_limit')
    return msg
  }
  return t('create.err_generic')
}
