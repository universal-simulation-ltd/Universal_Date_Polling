// A poll's reply-by day: the last day people can answer, in the poll's own
// timezone. The server refuses answers after it; this is what the page says.
//
// `reply_by` is a column a server may not have yet. Reads return whole rows, so
// the key being there at all is the sign that it does, and until then the
// setting is simply not offered.

import type { Poll } from './types'
import { addCalendarDays, zonedDayAndMinute, zonedWallClockToInstant } from './time'

export function replyBySupported(row: Partial<Pick<Poll, 'reply_by'>>): boolean {
  return row.reply_by !== undefined
}

/** True from midnight at the end of the reply-by day. */
export function replyByPassed(poll: Pick<Poll, 'reply_by' | 'timezone'>, now: number = Date.now()): boolean {
  if (!poll.reply_by) return false
  return now >= zonedWallClockToInstant(`${addCalendarDays(poll.reply_by, 1)}T00:00`, poll.timezone).getTime()
}

/** Today in the poll's timezone: the earliest day worth choosing. */
export function earliestReplyBy(timezone: string, now: Date = new Date()): string {
  return zonedDayAndMinute(now, timezone).day
}
