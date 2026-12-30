// The reply-by day: guests are told it and can't answer after it, the host can
// set, move and clear it, and none of it shows on a server without the column.
//
// Backend stubbed at the network boundary, as in the other suites.
//
//   node e2e/replyby.e2e.mjs            (SHOTS=<dir> also saves screenshots)

import { checker, freePort, launch, seedHostSession, startDevServer } from './harness.mjs'

const { check, finish } = checker()

const HOST_ID = '11111111-1111-4111-8111-111111111111'
const SHOTS = process.env.SHOTS
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const poll = (extra = {}) => ({
  id: 'reply123', title: 'Team dinner', host_user_id: HOST_ID, timezone: 'Europe/London',
  mode: 'times', slots: [{ id: 'slot-a', start: `${day(40)}T14:00`, durationMins: 60 }],
  theme: 'orange', branding: null, location: null,
  booking_mode: false, final_slot_id: null, final_notified_slot_id: null,
  booking_notify_failed: null, notify_on_response: false, editing_since: null,
  created_at: '2026-06-01T09:00:00Z', expires_at: null, ...extra,
})

async function open(browser, { row, host = false, width = 1280, fail = false }) {
  const page = await browser.newPage({ viewport: { width, height: 800 } })
  const saves = []
  const json = (r, body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  const user = { id: HOST_ID, email: 'host@example.com', aud: 'authenticated', role: 'authenticated' }
  await page.route('**/rest/v1/**', (r) => json(r, []))
  await page.route('**/functions/v1/**', (r) => json(r, {}, 500))
  await page.route('**/auth/v1/**', (r) => (host ? json(r, user) : json(r, { message: 'no session' }, 401)))
  await page.route('**/rest/v1/rpc/get_poll', (r) => json(r, row))
  await page.route('**/rest/v1/rpc/get_poll_responses', (r) => json(r, []))
  await page.route('**/rest/v1/polls*', (r) => {
    if (r.request().method() !== 'PATCH') return json(r, [])
    saves.push(JSON.parse(r.request().postData() ?? '{}'))
    // Refused by a policy is not an error: the save answers with no rows.
    return fail === 'refused' ? json(r, []) : fail ? json(r, { message: 'no' }, 500) : json(r, [{ id: row.id }])
  })
  if (host) await seedHostSession(page, HOST_ID)
  await page.goto(`${base}/p/reply123`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(800)
  return { page, saves, body: () => page.evaluate(() => document.body.innerText) }
}

const port = await freePort()
const server = await startDevServer(port)
const browser = await launch()
const base = `http://localhost:${port}`

try {
  let t = await open(browser, { row: poll({ reply_by: day(5) }), width: 375 })
  check('a guest is told the day', (await t.body()).includes('Please reply by'))
  check('and can answer', await t.page.getByRole('button', { name: 'Save my availability' }).isVisible())
  check('but not change it', (await t.page.locator('input[type="date"]').count()) === 0)
  await t.page.close()

  t = await open(browser, { row: poll({ reply_by: day(-3) }), width: 375 })
  check('after it, answers are closed', (await t.body()).includes('Answers closed after') && (await t.page.getByRole('button', { name: 'Save my availability' }).count()) === 0)
  check('and nobody is invited to be the first', !/first/i.test(await t.body()))
  if (SHOTS) await t.page.screenshot({ path: `${SHOTS}/reply-closed-375.png` })
  await t.page.close()

  t = await open(browser, { row: poll(), host: true })
  check('a server without the column offers nothing', (await t.page.locator('input[type="date"]').count()) === 0 && !(await t.body()).includes('Reply by'))
  await t.page.close()

  t = await open(browser, { row: poll({ reply_by: null }), host: true, width: 375 })
  await t.page.getByLabel('Reply by').fill(day(-2))
  await t.page.waitForTimeout(200)
  check('a day already gone is not saved', t.saves.length === 0, JSON.stringify(t.saves))
  await t.page.getByLabel('Reply by').fill(day(6))
  await t.page.waitForTimeout(400)
  check('the host sets it by picking a day', t.saves.length === 1 && t.saves[0].reply_by === day(6), JSON.stringify(t.saves))
  check('and sees what guests see', (await t.body()).includes('Please reply by'))
  if (SHOTS) await t.page.screenshot({ path: `${SHOTS}/reply-host-375.png` })
  await t.page.getByRole('button', { name: 'No date' }).click()
  await t.page.waitForTimeout(300)
  check('the field empties too', (await t.page.getByLabel('Reply by').inputValue()) === '')
  check('and clears it', t.saves.length === 2 && t.saves[1].reply_by === null, JSON.stringify(t.saves))
  check('no sideways scroll', await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await t.page.close()

  t = await open(browser, { row: poll({ reply_by: null }), host: true, fail: true })
  await t.page.getByLabel('Reply by').fill(day(6))
  await t.page.waitForTimeout(500)
  check('a failed save says so and goes back', (await t.body()).includes('could not be saved') && !(await t.body()).includes('Please reply by'))
  await t.page.close()

  t = await open(browser, { row: poll({ reply_by: null }), host: true, fail: 'refused' })
  await t.page.getByLabel('Reply by').fill(day(6))
  await t.page.waitForTimeout(500)
  check('so does one the server quietly refused', (await t.body()).includes('could not be saved') && !(await t.body()).includes('Please reply by'))
  await t.page.close()
} finally {
  await browser.close()
  server.kill()
}
finish()
