import { useEffect, useSyncExternalStore } from 'react'
import { chooseScopedSessionStorage, isPracticing, peekSharedAccount, useUniversal } from '@unisim/sdk'
import { deviceOwner, onDeviceOwner, setDeviceOwner, type DeviceOwner } from '../lib/deviceOwner'

/** How long a session may take to load, with no sign-in kept on the device,
 *  before whoever is here is taken to be signed out. */
const NOBODY_AFTER_MS = 5000

/**
 * Tells lib/deviceOwner.ts who is signed in. Used once, at the root.
 *
 * Until the session has loaded, and offline with a sign-in that is due its
 * refresh (which reads as nobody), the sign-in kept on the device says who it
 * is: a person on a train still has their own links. Signing out empties it.
 * With none kept, a session still loading may be one just arriving, so it is
 * waited for.
 *
 * `noAccounts` is not asked: it takes the account rows off the page, but a
 * sign-in the browser already holds is still followed.
 */
export function useDeviceOwner(): void {
  const { config, session, loading } = useUniversal()
  const uid = session?.user && session.user.is_anonymous !== true ? session.user.id : null

  useEffect(() => {
    if (uid) { setDeviceOwner(uid); return }
    if (isPracticing()) { setDeviceOwner(null); return }
    let over = false
    const timer = window.setTimeout(() => { if (deviceOwner() === undefined) setDeviceOwner(null) }, NOBODY_AFTER_MS)
    void peekSharedAccount(chooseScopedSessionStorage(config).storage).catch(() => null).then((kept) => {
      if (over) return
      if (kept && !kept.anonymous) setDeviceOwner(kept.id)
      else if (!loading) setDeviceOwner(null)
    })
    return () => { over = true; window.clearTimeout(timer) }
  }, [uid, loading, config])
}

/** Who is here, for a screen that shows what they keep: drawn again when it is
 *  known, and if they change. */
export function useWhoIsHere(): DeviceOwner {
  return useSyncExternalStore(onDeviceOwner, deviceOwner)
}
