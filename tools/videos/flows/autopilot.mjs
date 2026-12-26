import fs from 'node:fs'
import path from 'node:path'
const places = (p) => p.getByRole('navigation', { name: 'Places' })
const levels = (p) => p.locator('.sf-choices').first()
const level = (p, name) => levels(p).getByText(name, { exact: true })
// The checks that run once a day already ran today, so only the new bug is looked into during the film.
const ranToday = (dir) => {
  const file = path.join(dir, 'data', 'jobs.json')
  const jobs = JSON.parse(fs.readFileSync(file, 'utf8')), now = new Date().toISOString()
  jobs.daily = { 'ANCR-5737': { 'spec-sync': now, improvements: now, monitor: now, 'monitor:first': now } }
  fs.writeFileSync(file, JSON.stringify(jobs))
}
// The sandbox runs no timers by itself: this is the app's own timer that finds work and asks.
const lookForWork = (base) => fetch(`${base}/api/sandbox/tick?name=jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
export default { prepare: ranToday, start: '/?at=settings&section=autopilot', steps: [
  { do: async ({ page, to, base, wait }) => { void lookForWork(base); await wait(300); await to(page.getByText('How much may Autopilot do?', { exact: true })) } },
  { do: async ({ page, to, zoom, area }) => { zoom(1.45, await area(levels(page))); await to(level(page, 'Off')) } },
  { do: async ({ page, to, base }) => { void lookForWork(base); await to(level(page, 'Ask me first')) } },
  { do: async ({ page, to }) => { await to(level(page, 'Recommended')) } },
  { do: async ({ page, click, to, wait, zoom, area, place }) => { await click(level(page, 'Custom')); const row = page.getByRole('group', { name: 'Look into new bugs', exact: true }); await row.waitFor(); await place(level(page, 'Custom'), 120); const list = await area(page.getByRole('list', { name: 'What Autopilot may do' })); zoom(1.45, { ...list, y: list.y - 60, height: 330 }); await to(row.getByRole('button', { name: 'Ask me', exact: true })); await wait(1300) } },
  { do: async ({ page, click, to, wait, zoom, area, place }) => { zoom(); await wait(300); await click(places(page).locator('.sf-place-work')); const yes = page.getByRole('button', { name: 'Create 3 tickets', exact: true }).first(); await yes.waitFor(); await place(yes, 300); const b = await area(yes); zoom(1.28, { x: 280, y: b.y - 20, width: 1000, height: 110 }); await to(yes); await wait(700); await to(page.getByRole('button', { name: 'Always do this for this project' }).first()); await wait(1600) } },
  { do: async ({ page, click, to, wait, zoom, area, place }) => { zoom(); await wait(300); await click(places(page).locator('.sf-place-activity')); await click(page.locator('main').getByText('History', { exact: true }).first()); const undo = page.getByRole('button', { name: 'Undo move' }).first(); await undo.waitFor(); await place(undo, 330); const b = await area(undo); zoom(1.3, { x: 640, y: b.y - 40, width: 640, height: 80 }); await to(undo); await wait(1200) } },
  { do: async ({ page, click, wait, zoom }) => { zoom(1.7, { x: 0, y: 560, width: 300, height: 80 }); await wait(700); await click(places(page).getByRole('button', { name: 'Pause all' })); await wait(2500) } },
] }
