// A respondent's edit token — what makes an answer theirs.
//
// Answers used to be keyed by NAME alone, so anyone with the poll link could
// overwrite somebody else's availability by typing the same name. Since
// platform migration 0284 the server hands back a random 32-character token the
// first time someone answers (it stores only a hash) and refuses to change, or
// change the email on, an answer that has one unless the token comes with the
// request. This file keeps those tokens on the device and builds the
// "your edit link" a respondent can open on another device:
//
//     https://opensource.unisim.co.uk/polling/p/<id>#edit=<token>
//
// Like the admin link (adminLink.ts), the token rides in the FRAGMENT, which
// browsers never send to a server, and the poll page takes it out of the
// address bar as soon as it has read it.
//
// Answers given before 0284 have no token: they stay updatable by name, and the
// first save that asks for a token (this app always asks) claims them.

import { accountKey, deviceOwner, type DeviceOwner } from './deviceOwner'

/** Same shape as an admin token: 32 characters of shortId's alphabet. */
const TOKEN_RE = /^[a-kmnp-z2-9]{32}$/

export function isEditToken(t: string): boolean {
  return TOKEN_RE.test(t)
}

/** The token in a URL fragment such as `#edit=…`, or null. */
export function editTokenFromHash(hash: string): string | null {
  const t = new URLSearchParams(hash.replace(/^#/, '')).get('edit')
  return t && isEditToken(t) ? t : null
}

/** The same fragment with the token taken out ('' when nothing else is left). */
export function hashWithoutEditToken(hash: string): string {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  params.delete('edit')
  const rest = params.toString()
  return rest ? `#${rest}` : ''
}

// ---- Kept on this device ----------------------------------------------------
// { pollId: { exactName: token } }. Keyed by the exact (trimmed) name because
// that is the server's key: "Sam" and "sam" are two different answers. More
// than one name per poll, because a shared family tablet answers for several
// people. Capped by poll so it cannot grow without end.
//
// Signed in, a key is kept for that account and used only while it is here
// (lib/deviceOwner.ts). The plain storage key holds the ones kept signed out,
// or before accounts were told apart: anybody at this browser has those.

const STORE_KEY = 'unipoll-response-tokens'
const STORE_MAX = 200

type Stored = Record<string, Record<string, string>>

function defaultStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

function readStore(storage: Pick<Storage, 'getItem'> | undefined, who: DeviceOwner): Stored {
  try {
    const raw = storage?.getItem(accountKey(STORE_KEY, who))
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Stored) : {}
  } catch {
    return {}
  }
}

function writeStore(storage: Storage, all: Stored, who: DeviceOwner): void {
  try {
    storage.setItem(accountKey(STORE_KEY, who), JSON.stringify(all))
  } catch {
    /* storage full or blocked — the respondent can still copy their edit link */
  }
}

/** Every token whoever is here holds for one poll, by exact name. */
export function responseTokens(
  pollId: string, storage: Storage | undefined = defaultStorage(), who: DeviceOwner = deviceOwner(),
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const w of who ? [null, who] : [null]) {
    const forPoll = readStore(storage, w)[pollId]
    if (!forPoll || typeof forPoll !== 'object') continue
    for (const [name, t] of Object.entries(forPoll)) if (typeof t === 'string' && isEditToken(t)) out[name] = t
  }
  return out
}

/** Keep a key for `who` (null = everybody here). Ask `deviceOwnerKnown()` for
 *  it when the work starts: there is no saving before that is known. */
export function rememberResponseToken(
  pollId: string,
  name: string,
  token: string,
  who: string | null,
  storage: Storage | undefined = defaultStorage(),
): void {
  const n = name.trim()
  if (!storage || !n || !isEditToken(token)) return
  // One already held is left where it is.
  if (responseTokens(pollId, storage, who)[n] === token) return
  const all = readStore(storage, who)
  const forPoll = { ...(all[pollId] ?? {}), [n]: token }
  // Re-insert at the end so the cap drops the polls touched longest ago.
  delete all[pollId]
  all[pollId] = forPoll
  const ids = Object.keys(all)
  for (const old of ids.slice(0, Math.max(0, ids.length - STORE_MAX))) delete all[old]
  writeStore(storage, all, who)
}

/** The answer is gone: out of this account's keys and everybody's. */
export function forgetResponseToken(
  pollId: string, name: string, storage: Storage | undefined = defaultStorage(), who: DeviceOwner = deviceOwner(),
): void {
  if (!storage) return
  const n = name.trim()
  for (const w of new Set([who ?? null, null])) {
    const all = readStore(storage, w)
    const forPoll = all[pollId]
    if (!forPoll || !(n in forPoll)) continue
    delete forPoll[n]
    if (Object.keys(forPoll).length === 0) delete all[pollId]
    writeStore(storage, all, w)
  }
}

// ---- Already answered -------------------------------------------------------
// Per poll: the name last used here to save an answer. An answer is protected by
// its edit token; this mark still matters for answers given BEFORE tokens
// (migration 0284), which anyone can update by name — it is how the page tells
// "my own old answer" (saving claims it) from "about to overwrite Sam's".
// Per account like the tokens above.

const answeredKey = (pollId: string) => `unipoll:answered:${pollId}`

export function answeredName(
  pollId: string, storage: Storage | undefined = defaultStorage(), who: DeviceOwner = deviceOwner(),
): string | null {
  try {
    return storage?.getItem(accountKey(answeredKey(pollId), who)) ?? storage?.getItem(answeredKey(pollId)) ?? null
  } catch {
    return null
  }
}

export function keepAnswered(
  pollId: string, name: string, who: string | null, storage: Storage | undefined = defaultStorage(),
): void {
  if (answeredName(pollId, storage, who) === name) return
  try {
    storage?.setItem(accountKey(answeredKey(pollId), who), name)
  } catch {
    /* storage blocked: the warning just can't remember this browser */
  }
}

/** That name's answer is gone. */
export function forgetAnswered(
  pollId: string, name: string, storage: Storage | undefined = defaultStorage(), who: DeviceOwner = deviceOwner(),
): void {
  try {
    for (const key of new Set([accountKey(answeredKey(pollId), who), answeredKey(pollId)])) {
      if (storage?.getItem(key) === name) storage.removeItem(key)
    }
  } catch { /* ignore */ }
}

// ---- Whose name is this? ----------------------------------------------------

/** What the name in the box means for this poll:
 *  - `new`: nobody has answered under it (or anything like it);
 *  - `mine`: this device holds its token, or gave this old (unclaimed) answer —
 *    saving updates it, and an old one is claimed on the way;
 *  - `claimed`: someone else's answer with a token — the server will refuse;
 *  - `unclaimed`: an answer from before tokens, not given here — saving
 *    replaces it (the old behaviour, so the page warns first);
 *  - `similar`: the same name in different capitals or spacing — a separate
 *    answer on the server, but people won't tell the two apart. */
export type NameStatus = 'new' | 'mine' | 'claimed' | 'unclaimed' | 'similar'

const fold = (s: string) => s.trim().toLowerCase()

export function nameStatus(
  name: string,
  responses: { name: string; claimed?: boolean }[],
  tokens: Record<string, string>,
  answeredAs: string | null,
): NameStatus {
  const n = name.trim()
  if (!n) return 'new'
  const exact = responses.find((r) => r.name === n)
  if (exact) {
    if (tokens[n]) return 'mine'
    if (exact.claimed) return 'claimed'
    return answeredAs === n ? 'mine' : 'unclaimed'
  }
  return responses.some((r) => fold(r.name) === fold(n)) ? 'similar' : 'new'
}
