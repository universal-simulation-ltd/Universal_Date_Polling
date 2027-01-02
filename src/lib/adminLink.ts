// A poll's private admin link.
//
// A guest host does not have to give an email address any more. Instead every
// poll a guest creates gets a secret: a 32-character random token, shown to the
// host once as a link of the form
//
//     https://opensource.unisim.co.uk/polling/p/<id>#admin=<token>
//
// Whoever opens that link can manage the poll (confirm a time, change it,
// delete it), on any device. The token is in the FRAGMENT on purpose: browsers
// never send the part after `#` to a server, so it is not in our logs, Cloudflare's,
// or a Referer header. The poll page takes it out of the address bar as soon as
// it has read it.
//
// The server only ever stores a SHA-256 hash of the token (`polls.admin_token_hash`),
// and swaps the token for host rights with `claim_poll(id, token)`, which makes
// the caller's session the poll's host. See `adminLinksSupported` in api.ts for
// how the app tells whether the server has that yet.

import { shortId } from './api'
import { accountKey, deviceOwner, type DeviceOwner } from './deviceOwner'

/** 32 characters from a 32-symbol alphabet: 160 random bits. */
export const ADMIN_TOKEN_LENGTH = 32

// shortId's alphabet (no 0/1/l/o): a-k, m, n, p-z, 2-9.
const TOKEN_RE = /^[a-kmnp-z2-9]{32}$/

export function newAdminToken(): string {
  return shortId(ADMIN_TOKEN_LENGTH)
}

export function isAdminToken(t: string): boolean {
  return TOKEN_RE.test(t)
}

/** The token in a URL fragment such as `#admin=…`, or null if there is none
 *  (or it is not the shape we make, so a mangled paste is not sent anywhere). */
export function adminTokenFromHash(hash: string): string | null {
  const t = new URLSearchParams(hash.replace(/^#/, '')).get('admin')
  return t && isAdminToken(t) ? t : null
}

/** The same fragment with the token taken out ('' when nothing else is left). */
export function hashWithoutAdminToken(hash: string): string {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  params.delete('admin')
  const rest = params.toString()
  return rest ? `#${rest}` : ''
}

/** Whether this browser can hash a token. WebCrypto needs a secure context;
 *  every place the app runs (https, localhost, the Capacitor shells) is one. */
export function canHashAdminTokens(): boolean {
  return typeof globalThis.crypto?.subtle?.digest === 'function'
}

/** Lower-case hex SHA-256 — what `polls.admin_token_hash` holds. */
export async function hashAdminToken(token: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

// ---- Kept on this device ----------------------------------------------------
// So the host can copy their admin link again from the poll page. Only on this
// device (localStorage), never sent anywhere; clearing the site's data
// forgets it. No limit on how many: for a poll made without an account this
// link is the only way to manage it.
//
// Signed in, a link is kept for that account and used only while it is here
// (lib/deviceOwner.ts). The plain key holds the ones kept signed out, or before
// accounts were told apart: anybody at this browser has those.

const STORE_KEY = 'unipoll-admin-links'

type Stored = Record<string, string>

function readStore(storage: Pick<Storage, 'getItem'> | undefined, who: DeviceOwner): Stored {
  try {
    const raw = storage?.getItem(accountKey(STORE_KEY, who))
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? (parsed as Stored) : {}
  } catch {
    return {}
  }
}

function defaultStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/** Keep a link for `who` (null = everybody here). Ask `deviceOwnerKnown()` for
 *  it when the work starts: there is no saving before that is known. */
export function rememberAdminToken(
  pollId: string, token: string, who: string | null, storage: Storage | undefined = defaultStorage(),
): void {
  if (!storage || !isAdminToken(token)) return
  // One already held is left where it is.
  if (storedAdminToken(pollId, storage, who) === token) return
  const all = readStore(storage, who)
  delete all[pollId]
  all[pollId] = token
  try {
    storage.setItem(accountKey(STORE_KEY, who), JSON.stringify(all))
  } catch {
    /* storage full or blocked — the host still has the link they were shown */
  }
}

const valid = (t: unknown): t is string => typeof t === 'string' && isAdminToken(t)

export function storedAdminToken(
  pollId: string, storage: Storage | undefined = defaultStorage(), who: DeviceOwner = deviceOwner(),
): string | null {
  const own = who ? readStore(storage, who)[pollId] : null
  if (valid(own)) return own
  const t = readStore(storage, null)[pollId]
  return valid(t) ? t : null
}

/** Every poll whose admin link whoever is here holds: everybody's, then their
 *  own, each newest remembered last. */
export function storedAdminTokens(
  storage: Storage | undefined = defaultStorage(), who: DeviceOwner = deviceOwner(),
): { id: string; token: string; own: boolean }[] {
  const list = (w: DeviceOwner) => Object.entries(readStore(storage, w))
    .filter(([, t]) => valid(t))
    .map(([id, token]) => ({ id, token, own: !!w }))
  const own = who ? list(who) : []
  const mine = new Set(own.map((s) => s.id))
  return [...list(null).filter((s) => !mine.has(s.id)), ...own]
}

/** Out of this account's links and everybody's. Another account's own copy stays. */
export function forgetAdminToken(
  pollId: string, storage: Storage | undefined = defaultStorage(), who: DeviceOwner = deviceOwner(),
): void {
  if (!storage) return
  for (const w of new Set([who ?? null, null])) {
    const all = readStore(storage, w)
    if (!(pollId in all)) continue
    delete all[pollId]
    try {
      storage.setItem(accountKey(STORE_KEY, w), JSON.stringify(all))
    } catch {
      /* ignore */
    }
  }
}
