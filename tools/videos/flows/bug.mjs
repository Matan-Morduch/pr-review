import fs from 'node:fs'
import path from 'node:path'
import { freshReview } from '../box.mjs'
const BUG = 'ANCR-9112', PR = 14790
export const btn = (p, n) => p.getByRole('button', { name: n, exact: true }).first()
export const edit = (dir, name, change) => { const file = path.join(dir, name); const value = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {}; fs.writeFileSync(file, JSON.stringify(change(value) ?? value)) }
export const answers = (dir, list) => edit(dir, 'answers.json', (known) => [...list, ...known])
export const json = (text, value) => `${text}\n${JSON.stringify(value)}`
export const api = async (base, at, body) => (await fetch(`${base}/api${at}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})).json()
export const tick = (base, name) => api(base, `/sandbox/tick?name=${name}`, {})
export const until = async (check) => { for (let i = 0; i < 60; i++) { if (await check()) return; await new Promise((done) => setTimeout(done, 200)) } throw new Error(`Did not happen: ${check}`) }
export const side = (p, name) => p.getByLabel('Places').getByRole('link', { name: new RegExp(`^${name}`) }).first()
/** Points just below the words, so the pointer does not cover them. */
export const under = (loc) => ({ scrollIntoViewIfNeeded: () => loc.scrollIntoViewIfNeeded(), boundingBox: async () => { const b = await loc.boundingBox(); return { x: b.x, y: b.y + b.height - 8, width: b.width, height: 16 } } })
/** A short Work page: one project with news, so that the row of the video is on the first screen. */
export const quiet = (dir) => {
  freshReview(dir)
  edit(dir, 'data/merge-queue.json', (v) => { v.entries = v.entries.filter((one) => one.number !== 14166) })
  edit(dir, 'data/improvements.json', () => ({ projects: {} }))
  edit(dir, 'herdr.json', () => ({}))
  for (const id of ['w-aaaa00009301', 'w-aaaa000a1e27', 'w-aaaa00007a5c']) fs.rmSync(path.join(dir, `data/work/${id}.json`))
}
const verifying = async (base) => (await api(base, '/jobs?ticket=ANCR-5737')).jobs.some((job) => job.kind === 'verify' && job.input.pr === String(PR))
export default { start: '/?at=work', prepare: (dir) => {
  quiet(dir)
  edit(dir, 'data/jobs.json', (v) => { const test = v.jobs.find((job) => job.kind === 'devtest'); test.result.bugs = test.result.bugs.slice(0, 1); test.result.questions = [] })
  edit(dir, 'answers.json', (known) => { for (const one of known) { if (/Investigate bug ticket/.test(one.match)) one.delayMs = 2300; if (/was merged$/.test(one.match)) one.delayMs = 3000 } })
  answers(dir, [{ match: `#${PR}.*Split the code I still have to review`, delayMs: 700, text: json('Here is the order.', { sections: [{ id: 'fee', parent: null, title: 'lateFee', what: 'Rounds the late fee by the decimals of the currency, not always by 2.', calledBy: ['The nightly late fee job'], context: [], ranges: [{ path: 'services/billing/fee.go', start: 1, end: 6 }], tag: 'logic' }] }) }])
}, steps: [
  { do: async ({ to, page, wait, zoom }) => { const row = (t) => under(page.locator('[data-row]', { hasText: t }).first()); zoom(1.2, { x: 288, y: 66, width: 968, height: 540 }); await to(row('New bug · Late fee')); await wait(300); await to(row('New bug from the test on demo')); await wait(500); await to(row('New bug from Slack')); await wait(500); await to(btn(page, 'New…')) } },
  { do: async ({ page, base, to, wait, zoom, area }) => { await page.evaluate((to) => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')) }, `/?item=bug:${BUG}`); const next = page.locator('.sf-next'); await next.waitFor(); void tick(base, 'jobs'); await wait(300); zoom(1.5, { ...(await area(next)), y: 170 }); await to(under(next)) } },
  { do: async ({ page, to, wait, zoom, area }) => { await btn(page, 'Fix it here').waitFor(); const card = page.getByLabel('Cause', { exact: true }); zoom(1.5, await area(card)); await page.getByText('Example', { exact: true }).click(); await to(under(card.getByText(/always rounds to 2/))); await wait(1500); await to(under(card.getByText('Claude is sure'))) } },
  { do: async ({ page, base, click, to, wait }) => { await to(under(btn(page, 'Fix it here'))); await wait(1400); await to(under(btn(page, 'Hand over'))); await wait(900); await to(under(btn(page, 'Not a bug'))); await wait(700); await click(btn(page, 'Fix it here')); await page.locator('.sf-next').getByText('Start review').waitFor(); await api(base, '/hub?fresh=1') } },
  { do: async ({ page, base, click, wait, zoom }) => { const go = page.locator('.sf-next').getByText('Start review'); await until(async () => (await api(base, '/hub')).projects.flatMap((one) => one.prs).some((pr) => pr.number === PR && pr.prepared && pr.status === 'ready')); await go.waitFor(); await click(go); zoom(); await btn(page, 'Viewed, next step').waitFor(); zoom(1.35, { x: 340, y: 90, width: 940, height: 470 }); await wait(1900); await click(btn(page, 'Viewed, next step')); await click(page.getByRole('button', { name: /^Approve and merge/ }).first()) } },
  { do: async ({ page, base, to, wait, zoom, area }) => {
    await until(async () => { await tick(base, 'merge-queue'); return (await api(base, '/merge-queue')).entries.some((one) => one.number === PR && one.state === 'merged') })
    await api(base, '/hub?fresh=1'); await api(base, '/automation/rollouts?ticket=ANCR-5737', { action: 'recheck', ids: [`anchor-g/mono#${PR}`] })
    await page.evaluate((to) => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')) }, `/?item=bug:${BUG}`); const next = page.locator('.sf-next'); await next.waitFor(); zoom(1.5, { ...(await area(next)), y: 170 }); await to(under(next))
    await until(async () => { await tick(base, 'jobs'); return verifying(base) }); await btn(page, 'Close…').waitFor(); await wait(700) } },
  { do: async ({ page, base, click, to, wait, zoom, area }) => { await click(btn(page, 'Close…')); const sheet = page.getByRole('dialog'); const row = sheet.getByText(`Move ${BUG} to Ready for QA`).first(); await row.waitFor(); zoom(1.4, await area(sheet)); await to(under(row)); await wait(1200); await click(sheet.getByRole('button', { name: 'Close it' })); await click(sheet.getByRole('button', { name: 'Finish' })); zoom(); await wait(300); await click(side(page, 'Settings')); const rule = page.getByText(/Bugs opened by Quinn Tester/).first(); await rule.waitFor(); zoom(1.5, await area(rule)); await to(under(rule)); await wait(1800) } },
] }
