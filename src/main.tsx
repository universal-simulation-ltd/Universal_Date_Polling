// Practice mode (SDK 0.274.0+): must run before anything reads storage.
import '@unisim/sdk/practice-boot'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { UniversalProvider, installBoxStyles, installButtonStyles, installTabStyles } from '@unisim/sdk'
import { Capacitor } from '@capacitor/core'
import type { ProductCode } from '@unisim/sdk'
import App from './App'
import { I18nRoot } from './i18n'
import { UsageTracker } from '@unisim/sdk'
import { SUITE_SUPABASE_URL, SUITE_SUPABASE_ANON } from './lib/supabase'
import { useDeviceOwner } from './hooks/useDeviceOwner'
import { useGuestSessionFollowsSuiteSignOut } from './lib/otpSession'
import { installBack } from './native/back'
import './index.css'

// Android's Back closes the phone app's pages and sheets first (native/back.ts).
installBack()

console.log(`build: ${import.meta.env.VITE_BUILD_SHA}`)

// Polling keeps its OWN client (src/lib/supabase.ts) on an isolated storage key
// for the guest host email-OTP flow. Separately, <UniversalProvider> is now
// wired to the REAL shared suite project so the SDK hooks (useUser /
// useSubscription / useOrgBranding / useProfile) can recognise a visitor who is
// already signed into the suite and personalise the poll for them — including
// showing their profile avatar + tier badge in the navbar.
//
// In production we set cookieDomain so the SDK session is read from the
// `.unisim.co.uk` suite cookie (cross-subdomain SSO). Locally there's no such
// cookie, so the SDK falls back to localStorage and enterprise mode is simply
// inert — the guest OTP flow is unaffected either way.
//
// IMPORTANT: use the SAME baked public fallback as the app's own client. Before
// this, the provider read VITE_SUPABASE_* directly and fell back to a placeholder
// project when those env vars were absent at build time — so on the deployed
// site the SDK couldn't reach the real project, the suite session never resolved,
// and the navbar showed no profile/avatar. (PDF was fine because its provider
// reads VITE_PLATFORM_SUPABASE_*, which are set in that build.)
const universalConfig = {
  supabaseUrl: SUITE_SUPABASE_URL,
  supabaseAnonKey: SUITE_SUPABASE_ANON,
  // 'polling' isn't in the SDK's ProductCode union yet; the value only scopes
  // changelog/usage, neither of which this navbar path uses.
  product: 'polling' as unknown as ProductCode,
  // Suite SSO cookie only exists in production under the shared parent domain.
  ...(import.meta.env.PROD ? { cookieDomain: '.unisim.co.uk' } : {}),
  // The SDK's anonymous daily open count (0.187.0: once a day, product + kind
  // of device, no identifier) runs on the website only. The iPhone and Android
  // apps don't send it — the stores already count installs. `desktop` is the mode the phone builds
  // are made in (package.json build:mobile), so either check is enough.
  openCount: !(Capacitor.isNativePlatform() || import.meta.env.MODE === 'desktop'),
  // The SDK's free Universal ID card after two minutes: not for somebody answering a poll.
  guestPrompt: () => !/\/p\//.test(window.location.pathname),
}

/** Signing out from the navbar signs the guest host out of this app too.
 *
 *  Renders nothing; it exists because the two clients above keep SEPARATE
 *  sessions, so the SDK's "Sign out" left this app's guest session in place and
 *  the page went on naming the account the user had just signed out of
 *  (2026-09-17). Mounted here rather than in App so it sits beside the other
 *  suite-wide concern, and inside the provider because it reads the suite
 *  session. See `lib/otpSession.ts`. */
function GuestSessionSync() {
  useGuestSessionFollowsSuiteSignOut()
  // Whose name and email address are filled in (lib/keptDetails.ts).
  useDeviceOwner()
  return null
}

// The suite's key buttons and tray tabs (SDK 0.216, BRANDING.md → Buttons,
// Tabs), used as `u-btn` / `u-tabs` class strings; index.css gives them a
// poll's own accent.
installButtonStyles()
installTabStyles()
// The suite's box marks (BRANDING.md → Boxes), also as class strings
// (u-box u-box--orbit / --key / --frame): the sheet goes in once; index.css
// gives the orbit arc and the leading bracket a poll's own accent.
installBoxStyles()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <UniversalProvider config={universalConfig}>
      <I18nRoot>
        <UsageTracker />
        <GuestSessionSync />
        <App />
      </I18nRoot>
    </UniversalProvider>
  </React.StrictMode>
)
