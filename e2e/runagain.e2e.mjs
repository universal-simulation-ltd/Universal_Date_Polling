// "Run again": a new poll from an old one, from the poll's own page and from
// "Your polls". The dates move on by whole weeks, a new poll is created with
// its own id, and nothing about the people who answered comes with it.
//
// Backend stubbed at the network boundary, as in the other suites.
//
//   node e2e/runagain.e2e.mjs            (SHOTS=<dir> also saves screenshots)

import { checker, freePort, launch, seedHostSession, startDevServer } from './harness.mjs'

const { check, finish } = checker()

const HOST_ID = '11111111-1111-4111-8111-111111111111'
const SHOTS = process.env.SHOTS
const DAY = 86_400_000
const iso = (ms) => new Date(Date.now() + ms).toISOString()
const OLD = {
  id: 'again123', title: 'Monthly team lunch', host_user_id: HOST_ID, timezone: 'Europe/London',
  mode: 'times', slots: [
    { id: 'slot-a', start: '2026-06-09T12:30', durationMins: 60 },
    { id: 'slot-b', start: '2026-06-11T13:00', durationMins: 45 },
  ],
  theme: 'blue', branding: null, location: 'Meeting room 5',
  booking_mode: false, final_slot_id: 'slot-a', final_notified_slot_id: null,
  booking_notify_failed: null, notify_on_response: false, editing_since: null,
  created_at: iso(-20 * DAY), expires_at: iso(70 * DAY),
}
const OPEN = { ...OLD, id: 'open1234', title: 'Still collecting', final_slot_id: null }
const ANSWERS = [{ id: 'r1', poll_id: 'again123', name: 'Priya', availability: { 'slot-a': 'yes' }, created_at: OLD.created_at, updated_at: OLD.created_at, claimed: true }]

async function stub(page, created) {
  const json = (r, body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  const user = { id: HOST_ID, email: 'host@example.com', aud: 'authenticated', role: 'authenticated' }
  await page.route('**/rest/v1/**', (r) => json(r, []))
  await page.route('**/functions/v1/**', (r) => json(r, { ok: true }))
  await page.route('**/functions/v1/calendar-oauth', (r) => json(r, {}, 500))
  await page.route('**/auth/v1/**', (r) => json(r, r.request().url().includes('/user') ? user : {}))
  await page.route('**/rest/v1/rpc/get_poll', (r) => json(r, OLD))
  await page.route('**/rest/v1/rpc/get_poll_responses', (r) => json(r, ANSWERS))
  await page.route('**/rest/v1/rpc/list_my_polls', (r) => json(r, [{ ...OLD, response_count: 1 }, { ...OPEN, response_count: 0 }]))
  await page.route('**/rest/v1/polls*', (r) => {
    if (r.request().method() !== 'POST') return json(r, [])
    const row = JSON.parse(r.request().postData() ?? '{}')
    created.push(row)
    return json(r, { ...OLD, ...row }, 201)
  })
}

const port = await freePort()
const server = await startDevServer(port)
const browser = await launch()
const base = `http://localhost:${port}`
const text = (page) => page.evaluate(() => document.body.innerText)
const weekday = (s) => new Date(`${s.slice(0, 10)}T00:00:00Z`).getUTCDay()

try {
  for (const from of ['poll page', 'your polls']) {
    const page = await browser.newPage({ viewport: { width: from === 'poll page' ? 1280 : 375, height: 800 } })
    const created = []
    const outside = []
    page.on('pageerror', (e) => outside.push(String(e)))
    await seedHostSession(page, HOST_ID)
    await stub(page, created)
    if (from === 'poll page') {
      await page.goto(`${base}/p/again123`, { waitUntil: 'networkidle' })
      await page.getByRole('link', { name: 'Run again' }).click()
    } else {
      await page.goto(`${base}/`, { waitUntil: 'networkidle' })
      await page.getByText('Monthly team lunch').waitFor({ timeout: 8000 })
      check('only a settled or expired poll offers it', (await page.getByRole('button', { name: 'Run again' }).count()) === 1)
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/again-list.png`, fullPage: true })
      await page.getByRole('button', { name: 'Run again' }).click()
    }
    await page.getByText('Copied from “Monthly team lunch”', { exact: false }).waitFor({ timeout: 8000 })
    await page.waitForTimeout(600)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/again-${from.replace(' ', '-')}.png`, fullPage: true })
    check(`${from}: the title comes across`, (await page.getByLabel('Poll title').inputValue().catch(() => '')) === OLD.title || (await page.locator(`input[value="${OLD.title}"]`).count()) === 1)
    check(`${from}: nobody's name does`, !(await text(page)).includes('Priya'))
    check(`${from}: the address is clean`, !page.url().includes('again'), page.url())
    check(`${from}: no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.getByRole('button', { name: /^Create/ }).last().click()
    await page.getByText('Your poll is live').waitFor({ timeout: 8000 })
    const row = created[0] ?? {}
    check(`${from}: a new poll with its own id`, created.length === 1 && row.id !== OLD.id, JSON.stringify(row))
    check(`${from}: same weekday and time, now ahead`,
      row.slots?.length === 2 && weekday(row.slots[0].start) === 2 && row.slots[0].start.endsWith('T12:30') && row.slots.every((s) => Date.parse(s.start) > Date.now()),
      JSON.stringify(row.slots))
    check(`${from}: same place, colour and how long the link lasts`,
      row.location === OLD.location && row.theme === 'blue' && Math.round((Date.parse(row.expires_at) - Date.now()) / DAY) === 90, JSON.stringify(row))
    check(`${from}: not confirmed, no errors`, !row.final_slot_id && outside.length === 0, outside.join())
    await page.close()
  }
} finally {
  await browser.close()
  server.kill()
}
finish()
