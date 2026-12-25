import { describe, expect, it } from 'vitest'
import { IDLE_AFTER_MS, REFRESH_EDITING_MS, REFRESH_IDLE_MS, REFRESH_MS, refreshDelay } from './liveRefresh'

describe('refreshDelay', () => {
  it('is quick while the page is in use and slow once it is left alone', () => {
    expect(refreshDelay({ editing: false, idleMs: 0 })).toBe(REFRESH_MS)
    expect(refreshDelay({ editing: false, idleMs: IDLE_AFTER_MS - 1 })).toBe(REFRESH_MS)
    expect(refreshDelay({ editing: false, idleMs: IDLE_AFTER_MS })).toBe(REFRESH_IDLE_MS)
  })
  it('stays quick while the host is changing the times', () => {
    expect(refreshDelay({ editing: true, idleMs: IDLE_AFTER_MS * 2 })).toBe(REFRESH_EDITING_MS)
  })
})
