import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  ADMIN_TOKEN_LENGTH, adminTokenFromHash, forgetAdminToken, hashAdminToken, hashWithoutAdminToken, isAdminToken,
  newAdminToken, rememberAdminToken, storedAdminToken, storedAdminTokens,
} from './adminLink'
import { probeAdminLinks } from './api'

function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => { m.delete(k) },
    setItem: (k, v) => { m.set(k, String(v)) },
  }
}

describe('admin tokens', () => {
  it('are 32 characters of the unambiguous alphabet, and differ each time', () => {
    const a = newAdminToken()
    const b = newAdminToken()
    expect(a).toHaveLength(ADMIN_TOKEN_LENGTH)
    expect(isAdminToken(a)).toBe(true)
    expect(a).not.toBe(b)
    expect(a).not.toMatch(/[01lo]/)
  })

  it('are read from the fragment, and anything mangled is ignored', () => {
    const t = newAdminToken()
    expect(adminTokenFromHash(`#admin=${t}`)).toBe(t)
    expect(adminTokenFromHash(`#x=1&admin=${t}`)).toBe(t)
    expect(adminTokenFromHash(`#admin=${t.slice(0, 20)}`)).toBeNull()
    expect(adminTokenFromHash('#admin=' + 'O'.repeat(32))).toBeNull()
    expect(adminTokenFromHash('')).toBeNull()
  })

  it('come out of the fragment without disturbing the rest of it', () => {
    const t = newAdminToken()
    expect(hashWithoutAdminToken(`#admin=${t}`)).toBe('')
    expect(hashWithoutAdminToken(`#x=1&admin=${t}`)).toBe('#x=1')
  })

  it('hash to lower-case hex SHA-256, the form polls.admin_token_hash holds', async () => {
    // sha256("abc") — the FIPS 180-2 test vector.
    expect(await hashAdminToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('are remembered per poll on this device, and can be forgotten', () => {
    const store = memoryStorage()
    const t = newAdminToken()
    rememberAdminToken('poll1', t, null, store)
    expect(storedAdminToken('poll1', store)).toBe(t)
    expect(storedAdminToken('poll2', store)).toBeNull()
    forgetAdminToken('poll1', store)
    expect(storedAdminToken('poll1', store)).toBeNull()
  })

  it('survive a corrupt store without throwing', () => {
    const store = memoryStorage()
    store.setItem('unipoll-admin-links', '{not json')
    expect(storedAdminToken('poll1', store)).toBeNull()
    rememberAdminToken('poll1', newAdminToken(), null, store)
    expect(storedAdminToken('poll1', store)).not.toBeNull()
  })
})

describe('probeAdminLinks', () => {
  const clientAnswering = (result: { error: { code: string } | null }) =>
    ({ rpc: async () => ({ data: false, ...result }) }) as unknown as SupabaseClient

  it('says yes when claim_poll answers', async () => {
    expect(await probeAdminLinks(clientAnswering({ error: null }))).toBe('yes')
  })

  it('says no when the server has no claim_poll yet — the email path stays', async () => {
    expect(await probeAdminLinks(clientAnswering({ error: { code: 'PGRST202' } }))).toBe('no')
  })

  it('says unknown on any other failure, so it is asked again later', async () => {
    expect(await probeAdminLinks(clientAnswering({ error: { code: '500' } }))).toBe('unknown')
    const throwing = { rpc: async () => { throw new Error('offline') } } as unknown as SupabaseClient
    expect(await probeAdminLinks(throwing)).toBe('unknown')
  })
})

describe('storedAdminTokens', () => {
  it('lists every poll this device holds a link for, and skips anything malformed', () => {
    const storage = memoryStorage()
    const a = newAdminToken()
    const b = newAdminToken()
    rememberAdminToken('poll-a', a, null, storage)
    rememberAdminToken('poll-b', b, null, storage)
    storage.setItem('unipoll-admin-links', JSON.stringify({ 'poll-a': a, 'poll-b': b, bad: 'nope' }))
    expect(storedAdminTokens(storage)).toEqual([{ id: 'poll-a', token: a, own: false }, { id: 'poll-b', token: b, own: false }])
    forgetAdminToken('poll-a', storage)
    expect(storedAdminTokens(storage)).toEqual([{ id: 'poll-b', token: b, own: false }])
    expect(storedAdminTokens(memoryStorage())).toEqual([])
  })
})

describe('admin links kept per account', () => {
  const A = newAdminToken()
  const B = newAdminToken()
  const SHARED = newAdminToken()
  const ids = (s: Storage, who: string | null) => storedAdminTokens(s, who).map((x) => x.id)

  it('are shown to the account that kept them, and come back with it', () => {
    const s = memoryStorage()
    rememberAdminToken('pa', A, 'a', s)
    rememberAdminToken('pb', B, 'b', s)
    expect(ids(s, 'a')).toEqual(['pa'])
    expect(ids(s, 'b')).toEqual(['pb'])
    expect(ids(s, null)).toEqual([])
    expect(storedAdminToken('pa', s, 'b')).toBeNull()
    expect(storedAdminToken('pa', s, null)).toBeNull()
    expect(storedAdminToken('pa', s, 'a')).toBe(A)
  })

  it('kept signed out or before this, are everybody\u2019s, and an account using one leaves it there', () => {
    const s = memoryStorage()
    s.setItem('unipoll-admin-links', JSON.stringify({ old: SHARED }))
    for (const who of ['a', 'b', null, undefined]) expect(storedAdminToken('old', s, who)).toBe(SHARED)
    rememberAdminToken('old', SHARED, 'a', s)
    expect(storedAdminToken('old', s, 'b')).toBe(SHARED)
    expect(s.length).toBe(1)
  })

  it('forgotten by one account stay with another that kept its own', () => {
    const s = memoryStorage()
    rememberAdminToken('p', A, 'a', s)
    rememberAdminToken('p', A, 'b', s)
    forgetAdminToken('p', s, 'b')
    expect(storedAdminToken('p', s, 'b')).toBeNull()
    expect(storedAdminToken('p', s, 'a')).toBe(A)
  })

  it('are never dropped for being many', () => {
    const s = memoryStorage()
    for (let i = 0; i < 260; i++) rememberAdminToken(`p${i}`, A, null, s)
    expect(storedAdminToken('p0', s, null)).toBe(A)
    expect(ids(s, null)).toHaveLength(260)
  })

  it('do nothing, quietly, with storage blocked', () => {
    const s = { ...memoryStorage(), getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } } as unknown as Storage
    rememberAdminToken('p', A, 'a', s)
    forgetAdminToken('p', s, 'a')
    expect(storedAdminTokens(s, 'a')).toEqual([])
  })
})
