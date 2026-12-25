export type ThemeName = 'orange' | 'blue' | 'pink' | 'green'

export const THEMES: { name: ThemeName; label: string; swatch: string }[] = [
  { name: 'orange', label: 'Orange', swatch: '#ea580c' },
  { name: 'blue', label: 'Blue', swatch: '#2563eb' },
  { name: 'pink', label: 'Pink', swatch: '#db2777' },
  { name: 'green', label: 'Green', swatch: '#16a34a' },
]

/** A poll's booking-page colour: a named preset, or a custom '#rrggbb' hex from
 *  the "+" picker. Stored verbatim in the `theme` column. */
export type Theme = ThemeName | string

const HEX_RE = /^#[0-9a-fA-F]{6}$/
export function isHexTheme(theme: string): boolean {
  return HEX_RE.test(theme)
}

/** A poll is either timed (meetings) or whole-day (trips). */
export type PollMode = 'times' | 'days'

/** Branding snapshot rendered on the public sharing page. Copied onto the poll
 *  at creation because logged-out respondents can't read the host's org. */
export interface PollBranding {
  source: 'org' | 'guest'
  name: string | null
  logo_url: string | null
  icon_url: string | null
  brand_color: string | null
}

/** A candidate the host proposes. `start` is wall-clock local time in the poll's
 *  timezone ('YYYY-MM-DDTHH:mm'); `durationMins` is the slot length. In a 'days'
 *  poll `start` is a bare 'YYYY-MM-DDT00:00' and `durationMins` is ignored. */
export interface Slot {
  id: string
  start: string
  durationMins: number
}

export interface Poll {
  id: string
  title: string
  /** ⚠️ Present only on a poll you just CREATED (the insert returns the row
   *  you wrote). `getPoll` omits it deliberately: it is the host's email
   *  address, no client code has ever displayed it, and it used to be
   *  readable by anyone who asked for the table. See migrations 0121/0122. */
  host_email?: string
  host_user_id: string
  timezone: string
  mode: PollMode
  slots: Slot[]
  theme: Theme
  branding: PollBranding | null
  /** Optional EVENT location — a meeting link (Teams / Zoom / Google Meet) or a
   *  physical place ("Meeting room 5"). One value for the whole poll (not
   *  per-slot); shown to respondents and carried into the calendar export. */
  location: string | null
  /** True = this is a 1:1 BOOKING PAGE, not a poll. The one person the link was
   *  sent to picks a slot and it is confirmed there and then, with a calendar
   *  invite to both people — no availability grid, and no host confirmation
   *  step. Opted into at creation; never inferred from the response count,
   *  because a second responder would then silently change what the link
   *  means. See migration 0120 and the book-poll-slot edge function. */
  booking_mode: boolean
  /** The slot the host has confirmed as the final chosen time (a `Slot.id`), or
   *  null while undecided. Set by the host on an ordinary poll, or by the guest
   *  themselves (server-side, via book-poll-slot) on a booking page. */
  final_slot_id: string | null
  /** The slot respondents were last emailed about by notify-poll-respondents,
   *  or null if the host has never sent the confirmation email. Stamped
   *  server-side after a successful send. */
  final_notified_slot_id: string | null
  /** Which side of a booking's confirmation emails failed to send — or null
   *  when nothing failed, which is almost every poll. Written server-side by
   *  book-poll-slot; see migration 0126.
   *
   *  Exists because email is the HOST's only notification channel: a booking
   *  whose emails both failed is otherwise completely invisible to them, and
   *  the slot is held regardless. An in-app flag rather than a retry queue —
   *  a permanent rejection retries forever and the host still never learns. */
  booking_notify_failed: 'host' | 'invitee' | 'both' | null
  /** When true, the host is emailed each time a new person responds. */
  notify_on_response: boolean
  /** Set while the host has gone back to change the times, renewed every few
   *  minutes while they edit, null otherwise (migration 0173). Only possible
   *  before anyone has answered. Optional because rows read before 0173
   *  don't carry it. See `lib/editing.ts` for when it counts as abandoned. */
  editing_since?: string | null
  /** Since platform 0358: the caller's uid when THIS session manages the poll
   *  through its private admin link without owning it (a signed-in account
   *  owns it, or another device took it over), else null. Asked on this app's
   *  own client, so it names that client's session. Absent before 0358. */
  viewer_manager_id?: string | null
  /** The last day ('YYYY-MM-DD', in the poll's timezone) people can answer, or
   *  null for no limit. Absent from a server without the column: see
   *  `lib/replyBy.ts`. */
  reply_by?: string | null
  created_at: string
  expires_at: string | null
}

/** Availability for a single slot. Absence of a slot key means "no answer";
 *  an explicit 'no' means the respondent marked themselves not free. */
export type Availability = 'yes' | 'maybe' | 'no'

export interface PollResponse {
  id: string
  poll_id: string
  name: string
  availability: Record<string, Availability>
  created_at: string
  updated_at: string
  /** Since migration 0284: the answer has an edit token, so only whoever holds
   *  it (or the host, to remove it) can change it. False for answers given
   *  before tokens, which stay updatable by name until a save claims them.
   *  Absent from a server without 0284. */
  claimed?: boolean
}

/** Client-side draft used to create a poll (server fills the rest). */
export interface NewPoll {
  id: string
  title: string
  timezone: string
  mode: PollMode
  slots: Slot[]
  theme: Theme
  branding: PollBranding | null
  location: string | null
  booking_mode: boolean
  expires_at: string | null
}

/** One of the caller's own polls as `list_my_polls` returns it (migration
 *  0130): every column `Poll` has except `host_email`, plus how many people
 *  have answered. The count comes back with the list because the respondents
 *  themselves don't: 0122 revoked `poll_responses` from client roles, so a
 *  host's "3 replies so far" has to be a number computed server-side. */
export interface MyPoll extends Omit<Poll, 'host_email'> {
  response_count: number
  /** Since platform 0358: listed because the caller manages it through its
   *  private admin link, while someone else owns it. Absent before 0358. */
  managed_by_link?: boolean
}
