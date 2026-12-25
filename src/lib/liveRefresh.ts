// How often an open poll page re-reads the poll and its answers, so results
// and a confirmed time appear by themselves. The backend is free-tier and a
// poll is often left open in a tab, so the page slows down when nobody is
// using it, and PollPage stops asking altogether while the tab is hidden.

/** While somebody is looking at the page. */
export const REFRESH_MS = 20_000
/** While the host is changing the times: the guest is waiting on this. */
export const REFRESH_EDITING_MS = 15_000
/** After this long without a touch, key press or new answer… */
export const IDLE_AFTER_MS = 10 * 60_000
/** …it asks this often instead. */
export const REFRESH_IDLE_MS = 2 * 60_000

export function refreshDelay({ editing, idleMs }: { editing: boolean; idleMs: number }): number {
  if (editing) return REFRESH_EDITING_MS
  return idleMs >= IDLE_AFTER_MS ? REFRESH_IDLE_MS : REFRESH_MS
}
