// Results that update by themselves: an open poll page picks up a new answer
// and a confirmed time without a reload, leaves half-finished choices alone,
// and stops asking while its tab is hidden.
//
// Backend stubbed at the network boundary, as in the other suites; the page's
// clock is moved on rather than waited for.
//
//   node e2e/live.e2e.mjs

import { checker, freePort, launch, startDevServer } from './harness.mjs'

const { check, finish } = checker()

const SLOTS = [
  { id: 'slot-a', start: '2030-06-10T14:00', durationMins: 60 },
  { id: 'slot-b', start: '2030-06-11T14:00', durationMins: 60 },
]
const poll = (extra = {}) => ({
  id: 'live1234', title: 'Team dinner', host_user_id: 'host-uid', timezone: 'Europe/London',
  mode: 'times', slots: SLOTS, theme: 'orange', branding: null, location: null,
  booking_mode: false, final_slot_id: null, final_notified_slot_id: null,
  booking_notify_failed: null, notify_on_response: false, editing_since: null,
  created_at: '2026-06-01T09:00:00Z', expires_at: null, ...extra,
})
const answer = (id, name, availability) => ({
  id, poll_id: 'live1234', name, availability, claimed: true,
  created_at: '2026-06-02T09:00:00Z', updated_at: '2026-06-02T09:00:00Z',
})

async function stub(page, server) {
  const json = (r, body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  await page.route('**/rest/v1/**', (r) => json(r, []))
  await page.route('**/functions/v1/**', (r) => json(r, { ok: true }))
  await page.route('**/auth/v1/**', (r) => json(r, { message: 'no session' }, 401))
  await page.route('**/rest/v1/rpc/get_poll', (r) => { server.reads += 1; return json(r, server.poll) })
  await page.route('**/rest/v1/rpc/get_poll_responses', (r) => json(r, server.responses))
}

const port = await freePort()
const server = await startDevServer(port)
const browser = await launch()
const base = `http://localhost:${port}`
const text = (page) => page.evaluate(() => document.body.innerText)

try {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  const state = { poll: poll(), responses: [answer('r1', 'Kim', { 'slot-a': 'yes' })], reads: 0 }
  await stub(page, state)
  await page.clock.install()
  await page.goto(`${base}/p/live1234`, { waitUntil: 'networkidle' })
  await page.clock.runFor(500)
  await page.getByText('1 person has responded', { exact: false }).waitFor({ timeout: 10000 })
  const step = async (ms) => { await page.clock.runFor(ms); await page.waitForTimeout(400) }

  await page.getByLabel('Your name').fill('Sam')
  const yes = page.getByRole('button', { name: /^Yes/ }).first()
  await yes.click()
  state.responses = [...state.responses, answer('r2', 'Priya', { 'slot-b': 'yes' })]
  await step(21_000)
  let body = await text(page)
  check('a new answer appears by itself', body.includes('Priya') && body.includes('2 people have responded'), body.slice(0, 300))
  check('unsaved choices are left alone', (await yes.getAttribute('aria-pressed')) === 'true' && (await page.getByLabel('Your name').inputValue()) === 'Sam')

  const hide = (hidden) => page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
  await hide(true)
  let before = state.reads
  await step(120_000)
  check('a hidden tab asks for nothing', state.reads === before, `${state.reads - before} reads`)

  state.poll = poll({ final_slot_id: 'slot-b' })
  await hide(false)
  await step(100)
  body = await text(page)
  check('coming back shows the confirmed time at once', /confirmed/i.test(body), body.slice(0, 400))
  check('and keeps the half-finished answer open', await page.getByRole('button', { name: 'Save my availability' }).isVisible())

  await step(11 * 60_000)
  before = state.reads
  await step(4 * 60_000)
  check('a tab nobody touches asks less often', state.reads - before <= 3, `${state.reads - before} reads in 4 minutes`)
  await ctx.close()

  const ctx2 = await browser.newContext()
  const page2 = await ctx2.newPage()
  const closed = { poll: poll({ expires_at: '2026-06-20T09:00:00Z' }), responses: [], reads: 0 }
  await stub(page2, closed)
  await page2.clock.install()
  await page2.goto(`${base}/p/live1234`, { waitUntil: 'networkidle' })
  await page2.clock.runFor(500)
  before = closed.reads
  await page2.clock.runFor(120_000)
  await page2.waitForTimeout(300)
  check('an expired poll is not re-read', closed.reads === before, `${closed.reads - before} reads`)
  await ctx2.close()
} finally {
  await browser.close()
  server.kill()
}
finish()
