// Saved links kept per account: a poll's admin link, the key to an answer and
// the "already answered" mark, with two accounts on one browser. Driven in a
// real browser against a stubbed backend.
//
// What it pins down:
//   1. Links kept signed out (or before accounts were told apart) show for
//      everybody: nobody, A and B.
//   2. An admin link A opens is A's: listed for A, not for B or signed out,
//      and back when A is.
//   3. An admin link works whoever is signed in.
//   4. A key from an answer A gave is A's, and the next account at the same
//      open page (two tabs, no reload) is left with none of it.
//   5. A save that is still on its way when A signs out is kept for A.
//   6. Nothing is written before it is known who is here.
//   7. With storage blocked the page still works.
//
//   node e2e/accountlinks.e2e.mjs

import { checker, fakeJwt, freePort, launch, startDevServer } from './harness.mjs'

const { check, finish } = checker()

const T = (c) => c.repeat(32)
const SLOT = { id: 'slot-a', start: '2026-06-10T14:00', durationMins: 60 }
const poll = (id, title) => ({
  id, title, host_user_id: 'someone-else', timezone: 'Europe/London', mode: 'times', slots: [SLOT], theme: 'orange',
  branding: null, location: null, booking_mode: false, final_slot_id: null, final_notified_slot_id: null,
  booking_notify_failed: null, notify_on_response: false, editing_since: null, created_at: '2026-06-01T09:00:00Z', expires_at: null,
})
const ADMIN = { shared00001: T('a'), forA0000001: T('b'), forB0000001: T('c') }
const TITLES = { shared00001: 'Shared poll', forA0000001: 'Poll of A', forB0000001: 'Poll of B' }
const SUITE = 'universal-suite-auth'

const session = (id, over = {}) => {
  const exp = Math.floor(Date.now() / 1000) + 3600
  return {
    access_token: fakeJwt(id, exp), refresh_token: `refresh-${id}`, token_type: 'bearer', expires_in: 3600, expires_at: exp,
    user: { id, email: `${id}@example.com`, aud: 'authenticated', role: 'authenticated', is_anonymous: false }, ...over,
  }
}
const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const sub = (route) => {
  try { return JSON.parse(Buffer.from((route.request().headers().authorization ?? '').split('.')[1], 'base64url').toString()).sub } catch { return null }
}

/** One server for every tab of a context. */
async function stub(context) {
  const s = { polls: {}, responses: [], claims: [], submits: [], hold: null }
  for (const id of Object.keys(TITLES)) s.polls[id] = poll(id, TITLES[id])
  await context.route('**/rest/v1/**', (r) => json(r, 200, []))
  await context.route('**/functions/v1/**', (r) => json(r, 200, { ok: true }))
  await context.route('**/functions/v1/calendar-oauth', (r) => json(r, 500, {}))
  await context.route('**/rest/v1/rpc/session_owes_two_step', (r) => json(r, 200, false))
  await context.route('**/auth/v1/**', (r) => json(r, 200, {}))
  await context.route('**/auth/v1/user', (r) => {
    const id = sub(r)
    return id ? json(r, 200, session(id).user) : json(r, 401, { message: 'no session' })
  })
  await context.route('**/auth/v1/signup*', (r) => json(r, 200, {
    ...session('guest'), user: { id: 'guest', aud: 'authenticated', role: 'authenticated', is_anonymous: true, email: '' },
  }))
  const args = (r) => JSON.parse(r.request().postData() ?? '{}')
  await context.route('**/rest/v1/rpc/get_poll', (r) => json(r, 200, s.polls[args(r).p_id ?? args(r).p_poll_id] ?? Object.values(args(r)).map((v) => s.polls[v]).find(Boolean) ?? null))
  await context.route('**/rest/v1/rpc/get_poll_responses', (r) => json(r, 200, s.responses))
  await context.route('**/rest/v1/rpc/claim_poll', (r) => {
    const a = args(r)
    const ok = !!a.p_poll_id && ADMIN[a.p_poll_id] === a.p_admin_token
    if (a.p_poll_id) s.claims.push(a.p_poll_id)
    if (ok) s.polls[a.p_poll_id] = { ...s.polls[a.p_poll_id], viewer_manager_id: 'guest' }
    return json(r, 200, ok)
  })
  await context.route('**/rest/v1/rpc/submit_response', async (r) => {
    const a = args(r)
    s.submits.push(a)
    if (s.hold) await s.hold
    const token = T({ Ann: 'd', Sam: 'e', Bo: 'f' }[a.p_name] ?? 'g')
    s.responses = [...s.responses.filter((x) => x.name !== a.p_name), { name: a.p_name, availability: a.p_availability, claimed: true, updated_at: new Date().toISOString() }]
    return json(r, 200, { edit_token: token })
  })
  return s
}

const store = (page) => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith('unipoll'))))
/** Somebody signs in, or out, before the next page load. */
const become = (page, who) => page.evaluate(([k, s]) => { if (s) localStorage.setItem(k, s); else localStorage.removeItem(k) }, [SUITE, who && JSON.stringify(session(who))])
const text = (page) => page.evaluate(() => document.body.innerText)
/** The suite sign-out reaching an open tab, as the SDK's client hears it from another. */
const elsewhere = (page, event, who) => page.evaluate(([k, e, s]) => {
  if (s) localStorage.setItem(k, JSON.stringify(s)); else localStorage.removeItem(k)
  const c = new BroadcastChannel(k)
  c.postMessage({ event: e, session: s })
  setTimeout(() => c.close(), 200)
}, [SUITE, event, who ? session(who) : null])

const port = await freePort()
const server = await startDevServer(port)
const browser = await launch()
const base = `http://localhost:${port}`

try {
  const context = await browser.newContext()
  const s = await stub(context)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))

  const listed = async (who) => {
    await become(page, who)
    await page.goto(base, { waitUntil: 'networkidle' })
    await page.waitForTimeout(700)
    const body = await text(page)
    return Object.values(TITLES).filter((t) => body.includes(t)).join(', ')
  }
  const open = async (who, id, token) => {
    await become(page, who)
    await page.goto('about:blank')
    await page.goto(`${base}/p/${id}#admin=${token}`, { waitUntil: 'networkidle' })
    await page.getByText('Your private admin link').first().waitFor({ timeout: 8000 }).catch(() => {})
    return (await text(page)).includes('Your private admin link')
  }

  await page.goto(base, { waitUntil: 'networkidle' })
  await page.evaluate((t) => localStorage.setItem('unipoll-admin-links', JSON.stringify({ shared00001: t })), ADMIN.shared00001)

  // 1 to 3 -------------------------------------------------------------------
  check('signed out: the link kept before this shows', await listed(null) === 'Shared poll')
  check('A sees it too', await listed('acc-a') === 'Shared poll')
  check('and B', await listed('acc-b') === 'Shared poll')
  check('an admin link works with A signed in', await open('acc-a', 'forA0000001', ADMIN.forA0000001))
  check('and another with B signed in', await open('acc-b', 'forB0000001', ADMIN.forB0000001))
  const kept = await store(page)
  check('each is kept under its own account', (kept['unipoll-admin-links:acc-a'] ?? '').includes('forA') && (kept['unipoll-admin-links:acc-b'] ?? '').includes('forB')
    && kept['unipoll-admin-links'] === JSON.stringify({ shared00001: ADMIN.shared00001 }), JSON.stringify(kept))
  // No session of this app's own from here, so the list comes from the device.
  await page.evaluate(() => localStorage.removeItem('unipoll-auth'))
  let got = await listed('acc-a')
  check('A has their own and the shared one', got === 'Shared poll, Poll of A', got)
  got = await listed('acc-b')
  check('switched to B: B\u2019s own and the shared one', got === 'Shared poll, Poll of B', got)
  got = await listed(null)
  check('signed out: the shared one alone', got === 'Shared poll', got)
  got = await listed('acc-a')
  check('A is back: nothing was lost', got === 'Shared poll, Poll of A', got)
  check('opened signed out, B\u2019s link still works', await open(null, 'forB0000001', ADMIN.forB0000001))
  await page.evaluate(() => localStorage.removeItem('unipoll-auth'))

  // 4. An answer, two tabs, and a sign-out the page only hears about ----------
  const answer = async (p, name) => {
    await p.getByLabel(/your name/i).first().fill(name)
    await p.getByRole('button', { name: /^(save|update)/i }).first().click()
  }
  await become(page, 'acc-a')
  await page.goto(`${base}/p/shared00001`, { waitUntil: 'networkidle' })
  const second = await context.newPage()
  await second.goto(`${base}/p/shared00001`, { waitUntil: 'networkidle' })
  await answer(page, 'Ann')
  await page.getByText('Your edit link').waitFor({ timeout: 8000 }).catch(() => {})
  let now = await store(page)
  check('A\u2019s key and mark are A\u2019s', (now['unipoll-response-tokens:acc-a'] ?? '').includes('Ann') && now['unipoll:answered:shared00001:acc-a'] === 'Ann'
    && !now['unipoll-response-tokens'] && !now['unipoll:answered:shared00001'], JSON.stringify(now))
  check('their edit link is on the page', (await text(page)).includes('Your edit link'))
  await elsewhere(second, 'SIGNED_OUT', null)
  await page.waitForTimeout(1200)
  check('signed out in another tab: the edit link has gone', !(await text(page)).includes('Your edit link'))
  check('and so has the name', await page.getByLabel(/your name/i).first().inputValue() === '')
  s.submits.length = 0
  await answer(page, 'Sam')
  await page.waitForTimeout(900)
  now = await store(page)
  check('the next answer is sent with no key of A\u2019s', s.submits.length === 1 && s.submits[0].p_edit_token === null, JSON.stringify(s.submits))
  check('and everybody\u2019s copy holds only that one', now['unipoll-response-tokens'] === JSON.stringify({ shared00001: { Sam: T('e') } }), now['unipoll-response-tokens'])
  await second.close()

  // 5. Signing out with a save on its way --------------------------------------
  await become(page, 'acc-b')
  await page.goto(`${base}/p/shared00001`, { waitUntil: 'networkidle' })
  let release
  s.hold = new Promise((r) => { release = r })
  await answer(page, 'Bo')
  await page.waitForTimeout(300)
  const other = await context.newPage()
  await other.goto(`${base}/p/shared00001`, { waitUntil: 'networkidle' })
  await elsewhere(other, 'SIGNED_OUT', null)
  await page.waitForTimeout(600)
  release(); s.hold = null
  await page.waitForTimeout(900)
  now = await store(page)
  check('a save B had begun is kept for B, not for everybody', (now['unipoll-response-tokens:acc-b'] ?? '').includes('Bo')
    && !(now['unipoll-response-tokens'] ?? '').includes('Bo') && now['unipoll:answered:shared00001'] === 'Sam' && now['unipoll:name'] === 'Sam', JSON.stringify(now))
  check('and B\u2019s edit link is not left on the page', !(await page.evaluate(() => [...document.querySelectorAll('input')].map((i) => i.value).join(' '))).includes(T('f')))
  await other.close()
  await page.close()

  // 6. Not known yet: a session still arriving ---------------------------------
  {
    const c2 = await browser.newContext()
    await stub(c2)
    const p = await c2.newPage()
    // An hour past its time, so the session waits on this refresh.
    let go
    const wait = new Promise((r) => { go = r })
    await c2.route('**/auth/v1/token*', async (r) => { await wait; return json(r, 200, session('acc-b')) })
    await p.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v) },
      [SUITE, JSON.stringify(session('acc-b', { expires_at: Math.floor(Date.now() / 1000) - 3600 }))])
    await p.goto(`${base}/p/forB0000001#edit=${T('h')}`, { waitUntil: 'domcontentloaded' })
    await p.waitForTimeout(4500)
    await answer(p, 'Bo')
    await p.waitForTimeout(900)
    const slow = await store(p)
    check('a slow sign-in: nothing goes to everybody\u2019s copy', !slow['unipoll-response-tokens'] && !slow['unipoll:name'] && !slow['unipoll:answered:forB0000001'], JSON.stringify(slow))
    go()
    await p.waitForTimeout(1200)
    check('it is B\u2019s', ((await store(p))['unipoll-response-tokens:acc-b'] ?? '').includes('Bo'), JSON.stringify(await store(p)))
    await c2.close()
  }

  // 7. Storage blocked ----------------------------------------------------------
  {
    const c3 = await browser.newContext()
    await stub(c3)
    const p = await c3.newPage()
    const broke = []
    p.on('pageerror', (e) => broke.push(e.message))
    await p.addInitScript(() => {
      // What is kept here is refused, read and write. (With ALL storage refused
      // the SDK's provider does not start, in any app.)
      const ours = /^unipoll(-admin-links|-response-tokens|:)/
      for (const m of ['getItem', 'setItem', 'removeItem']) {
        const real = Storage.prototype[m]
        Storage.prototype[m] = function (k, ...rest) { if (ours.test(k)) throw new Error('blocked'); return real.call(this, k, ...rest) }
      }
    })
    await p.goto(`${base}/p/shared00001`, { waitUntil: 'networkidle' })
    await answer(p, 'Sam')
    await p.getByText('Your edit link').waitFor({ timeout: 8000 }).catch(() => {})
    check('storage blocked: the answer is saved and its edit link shown', (await text(p)).includes('Your edit link'), (await text(p)).slice(0, 500))
    check('and nothing broke', broke.length === 0, broke.join(' | '))
    await c3.close()
  }
  check('no errors on the page', errors.length === 0, errors.join(' | '))
} finally {
  await browser.close()
  server.kill()
}
finish()
