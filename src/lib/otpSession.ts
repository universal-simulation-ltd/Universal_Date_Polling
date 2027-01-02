import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useUser } from '@unisim/sdk'
import { supabase } from './supabase'
import { shouldClearGuestSession } from './authReturn'

// The guest host's own session (this app's client), as React state that FOLLOWS
// the client instead of being read once.
//
// Both screens used to call `currentUser()` in a mount effect, so any later
// change — signing out from the navbar, a session arriving from an email link —
// left the page naming an account that was no longer signed in.

export interface GuestUser {
  id: string
  email: string | null
}

/**
 * The guest host signed into THIS app, kept current.
 *
 * `undefined` while the first read is in flight, so a caller can tell "not
 * known yet" from "nobody" and avoid flashing the email step at a host who is
 * about to be recognised.
 */
export function useOtpUser(): GuestUser | null | undefined {
  const [user, setUser] = useState<GuestUser | null | undefined>(undefined)

  useEffect(() => {
    let live = true
    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (!live) return
        setUser(data.user ? { id: data.user.id, email: data.user.email ?? null } : null)
      })
      .catch(() => { if (live) setUser(null) })

    // Fires for this client only: its own sign-in, sign-out and token refresh.
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!live) return
      setUser(session?.user ? { id: session.user.id, email: session.user.email ?? null } : null)
    })

    return () => { live = false; sub.subscription.unsubscribe() }
  }, [])

  return user
}

// The suite account last seen in this app. A switch reloads the page, so the
// account it came from is only known from here.
const SUITE_KEY = 'unipoll:suite-account'

function suiteAccount(): string | null {
  try { return localStorage.getItem(SUITE_KEY) } catch { return null }
}
function noteSuiteAccount(uid: string | null): void {
  try {
    if (uid) localStorage.setItem(SUITE_KEY, uid)
    else localStorage.removeItem(SUITE_KEY)
  } catch { /* storage blocked: only a change within the page is seen */ }
}

// Set while a guest session is being ended. The SDK reloads the page once
// somebody has signed out (0.338.0), which can cut that off, and the page after
// it sees nobody: this says there is still one to end.
const ENDING_KEY = 'unipoll:ending-guest'

function ending(): boolean {
  try { return localStorage.getItem(ENDING_KEY) !== null } catch { return false }
}
function noteEnding(on: boolean): void {
  try {
    if (on) localStorage.setItem(ENDING_KEY, '1')
    else localStorage.removeItem(ENDING_KEY)
  } catch { /* as above */ }
}

// Whether the check below has been made on this page. A link that takes a poll
// over (an admin link, an emailed one) gives this app a session, and must not be
// given the one that is about to be ended.
let settled = false
const waiting = new Set<() => void>()
function settle(): void {
  settled = true
  for (const fn of [...waiting]) fn()
}

/** True once the guest session is known to be staying: see above. */
export function useGuestSessionSettled(): boolean {
  return useSyncExternalStore(
    (fn) => { waiting.add(fn); return () => { waiting.delete(fn) } },
    () => settled,
  )
}

/**
 * Sign the guest host out of this app when the SUITE session goes away, or is
 * swapped for another account's (the personal / work switch).
 *
 * The navbar's "Sign out" is the SDK's, and it only clears the suite client —
 * this app's separate guest session survived it, which is why signing out and
 * back in as somebody else left the old account on screen (2026-09-17).
 *
 * Mounted once, in App. Deliberately one-directional: signing out of this app's
 * guest session does NOT touch the suite session, which belongs to every other
 * suite app on the domain too.
 *
 * ⚠️ `scope: 'local'`, never the default (global). The address somebody hosts
 * under is often their Universal ID's too, so a global sign-out here would end
 * the account they have just switched away from, on all their devices.
 */
export function useGuestSessionFollowsSuiteSignOut(): void {
  const { user, loading } = useUser()
  const previous = useRef<string | null>(null)

  useEffect(() => {
    // Nobody is here yet; that is not the same as nobody. A sign-in that cannot
    // be checked just now (no signal) does not hold a link up for ever.
    if (loading) {
      const timer = window.setTimeout(settle, 5000)
      return () => window.clearTimeout(timer)
    }
    const next = user?.id ?? null
    const prev = previous.current ?? (next || ending() ? suiteAccount() : null)
    const done = () => {
      noteEnding(false)
      // Offline, a session due its refresh reads as nobody: still the same person.
      if (next || previous.current || navigator.onLine) noteSuiteAccount(next)
      previous.current = next
      settle()
    }
    if (!shouldClearGuestSession(prev, next)) { done(); return }
    // ⚠️ Noted only once the session is really gone. The page doing a switch
    // sees the new account a moment before it reloads, and the reload can cut
    // this off: the page after it must still find that there is one to clear.
    noteEnding(true)
    void supabase.auth.signOut({ scope: 'local' }).then(({ error }) => { if (!error) done() }, () => {}).finally(settle)
  }, [user, loading])
}
