import { describe, expect, it } from 'vitest'
import { againSlots, againValidity } from './runAgain'

let n = 0
const id = () => `new-${++n}`
const slot = (start: string, durationMins = 60) => ({ id: 'old', start, durationMins })

describe('againSlots', () => {
  const now = Date.parse('2026-12-25T12:00:00Z') // a Friday

  it('keeps the weekday, the clock time and the gaps between them', () => {
    const out = againSlots({ timezone: 'Europe/London', slots: [slot('2026-06-09T10:00'), slot('2026-06-11T14:30', 30)] }, id, now)
    expect(out.map((s) => s.start)).toEqual(['2026-12-29T10:00', '2026-12-31T14:30'])
    expect(out.map((s) => s.durationMins)).toEqual([60, 30])
  })
  it('gives every time a new id', () => {
    const out = againSlots({ timezone: 'UTC', slots: [slot('2026-06-09T10:00'), slot('2026-06-10T10:00')] }, id, now)
    expect(new Set(out.map((s) => s.id)).size).toBe(2)
    expect(out.every((s) => s.id !== 'old')).toBe(true)
  })
  it('skips a week that has already started', () => {
    const out = againSlots({ timezone: 'UTC', slots: [slot('2026-12-23T10:00'), slot('2026-12-28T10:00')] }, id, now)
    expect(out.map((s) => s.start)).toEqual(['2026-12-30T10:00', '2027-01-04T10:00'])
  })
  it('leaves dates that are all still ahead where they are', () => {
    expect(againSlots({ timezone: 'UTC', slots: [slot('2027-02-01T09:00')] }, id, now)[0].start).toBe('2027-02-01T09:00')
  })
  it('moves whole days too, and never offers today', () => {
    expect(againSlots({ timezone: 'UTC', slots: [slot('2026-12-18T00:00', 1440)] }, id, now)[0].start).toBe('2027-01-01T00:00')
  })
  it('copes with a poll that has no times', () => {
    expect(againSlots({ timezone: 'UTC', slots: [] }, id, now)).toEqual([])
  })
})

describe('againValidity', () => {
  const created_at = '2026-06-01T09:00:00Z'
  it('takes the same length when it is one of the choices', () => {
    expect(againValidity({ created_at, expires_at: '2026-08-30T09:00:00Z' }, [7, 30, 90, 180])).toBe(90)
  })
  it('otherwise says nothing', () => {
    expect(againValidity({ created_at, expires_at: '2026-06-13T09:00:00Z' }, [7, 30])).toBeNull()
    expect(againValidity({ created_at, expires_at: null }, [7, 30])).toBeNull()
  })
})
