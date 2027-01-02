// The name and email address last used to answer a poll, kept on this device to
// save typing. Signed in, they are that account's: filled in for it alone, and
// there again when it comes back (lib/deviceOwner.ts). The plain keys hold what
// was given signed out, or before this was kept, and fill in for anybody who
// has none of their own yet.

import { accountKey, deviceOwner } from './deviceOwner'

export const NAME_KEY = 'unipoll:name'
export const EMAIL_KEY = 'unipoll:email'
type Key = typeof NAME_KEY | typeof EMAIL_KEY

export function keptDetail(key: Key): string {
  try {
    return localStorage.getItem(accountKey(key, deviceOwner())) ?? localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

/** `who`: see deviceOwnerKnown. */
export function keepDetail(key: Key, value: string, who: string | null): void {
  try {
    localStorage.setItem(accountKey(key, who), value)
  } catch {
    /* storage blocked: it is typed again next time */
  }
}
