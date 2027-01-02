import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setDeviceOwner } from './deviceOwner'
import { EMAIL_KEY, NAME_KEY, keepDetail, keptDetail } from './keptDetails'

describe('the name and email kept on this device', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    })
    setDeviceOwner(null)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('are each account’s own, and come back with it', () => {
    setDeviceOwner('a')
    keepDetail(NAME_KEY, 'Ann', 'a')
    keepDetail(EMAIL_KEY, 'ann@example.com', 'a')
    setDeviceOwner('b')
    expect(keptDetail(NAME_KEY)).toBe('')
    expect(keptDetail(EMAIL_KEY)).toBe('')
    keepDetail(NAME_KEY, 'Bo', 'b')
    setDeviceOwner(null)
    expect(keptDetail(NAME_KEY)).toBe('')
    setDeviceOwner('a')
    expect(keptDetail(NAME_KEY)).toBe('Ann')
    expect(keptDetail(EMAIL_KEY)).toBe('ann@example.com')
  })

  it('given signed out, fill in for anybody with none of their own', () => {
    keepDetail(NAME_KEY, 'Sam', null)
    setDeviceOwner('a')
    expect(keptDetail(NAME_KEY)).toBe('Sam')
    keepDetail(NAME_KEY, 'Ann', 'a')
    expect(keptDetail(NAME_KEY)).toBe('Ann')
    setDeviceOwner(null)
    expect(keptDetail(NAME_KEY)).toBe('Sam')
  })
})
