import { describe, expect, it } from 'vitest'
import { earliestReplyBy, replyByPassed, replyBySupported } from './replyBy'

describe('reply-by day', () => {
  it('is only offered once the server has the column', () => {
    expect(replyBySupported({})).toBe(false)
    expect(replyBySupported({ reply_by: null })).toBe(true)
  })
  it('lasts to the end of that day in the timezone of the poll', () => {
    const poll = { reply_by: '2026-07-10', timezone: 'America/New_York' }
    expect(replyByPassed(poll, Date.parse('2026-07-11T03:59:00Z'))).toBe(false)
    expect(replyByPassed(poll, Date.parse('2026-07-11T04:00:00Z'))).toBe(true)
  })
  it('never passes when there is none', () => {
    expect(replyByPassed({ reply_by: null, timezone: 'UTC' })).toBe(false)
    expect(replyByPassed({ timezone: 'UTC' })).toBe(false)
  })
  it('starts from today where the poll is', () => {
    expect(earliestReplyBy('Pacific/Auckland', new Date('2026-07-10T18:00:00Z'))).toBe('2026-07-11')
  })
})
