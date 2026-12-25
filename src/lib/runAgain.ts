// "Run again": a new poll from an old one. The dates move on by whole weeks, so
// a Tuesday 10:00 stays a Tuesday 10:00, to the first week where every one of
// them is still ahead. Nobody's answers, name or email come with it.

import type { Poll, Slot } from './types'
import { addCalendarDays, slotDayKey, slotInstant } from './time'

/** The query parameter the poll page opens the create page with. */
export const AGAIN_PARAM = 'again'

const WEEK_MS = 7 * 86_400_000

export function againSlots(
  poll: Pick<Poll, 'slots' | 'timezone'>,
  newId: () => string,
  now: number = Date.now(),
): Slot[] {
  if (poll.slots.length === 0) return []
  const first = Math.min(...poll.slots.map((s) => slotInstant(s.start, poll.timezone).getTime()))
  let weeks = Math.max(0, Math.floor((now - first) / WEEK_MS))
  const moved = (n: number) => poll.slots.map((s) => ({
    ...s,
    start: `${addCalendarDays(slotDayKey(s), n * 7)}${s.start.slice(10)}`,
  }))
  // The clocks may change on the way, so ask the moved times themselves.
  while (moved(weeks).some((s) => slotInstant(s.start, poll.timezone).getTime() <= now)) weeks += 1
  return moved(weeks).map((s) => ({ ...s, id: newId() }))
}

/** How long the old poll's link was made to last, if that is still a choice. */
export function againValidity(poll: Pick<Poll, 'created_at' | 'expires_at'>, choices: number[]): number | null {
  if (!poll.expires_at) return null
  const days = Math.round((Date.parse(poll.expires_at) - Date.parse(poll.created_at)) / 86_400_000)
  return choices.includes(days) ? days : null
}
