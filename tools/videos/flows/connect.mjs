import fs from 'node:fs'
import path from 'node:path'
const btn = (p, n) => p.getByRole('button', { name: n, exact: true }).first()
const places = (p) => p.getByRole('navigation', { name: 'Places' })
const sheet = (p) => p.getByRole('dialog').last()
// A new copy: nothing saved yet, and no Claude session open on the machine it starts with.
const newCopy = (dir) => {
  fs.rmSync(path.join(dir, 'data'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'data', 'work'), { recursive: true })
  fs.rmSync(path.join(dir, 'herdr.json'), { force: true })
  fs.rmSync(path.join(dir, 'home', 'dev-vm', '.claude', 'sessions'), { recursive: true, force: true })
}
export default { prepare: newCopy, start: '/?at=work', steps: [
  { do: async ({ page, click, wait }) => { await wait(300); await click(places(page).getByText('Settings', { exact: true })); await wait(500); await click(page.getByRole('link', { name: 'Connections', exact: true })) } },
  { do: async ({ page, click, type, wait, zoom, area }) => { const row = page.getByRole('list', { name: 'Services' }).or(page.getByLabel('Services')).first(); zoom(1.3, await area(row)); await wait(700); await click(btn(page, 'Connect Linear')); await wait(200); zoom(1.5, await area(sheet(page))); await wait(500); await type('lin_api_made_up_example'); await wait(300); await click(btn(page, 'Save key')); await sheet(page).waitFor({ state: 'hidden' }); zoom(1.5, await area(row)); await wait(1300) } },
  { do: async ({ page, click, type, wait, zoom, area, place }) => { zoom(); const add = btn(page, 'Add a machine'); await place(add, 200); await click(add); await wait(300); const b = await area(sheet(page)); zoom(1.6, { ...b, height: 200 }); await wait(500); await type('MacBook'); await wait(300); await click(page.getByPlaceholder('user@host')); await type('me@my-macbook'); await wait(1300); zoom(); await wait(700); await click(sheet(page).getByRole('button', { name: 'Add', exact: true })); await sheet(page).waitFor({ state: 'hidden' }) } },
  { do: async ({ page, click, to, wait, zoom, area }) => { const check = page.getByRole('button', { name: 'Check now', exact: true }); await check.waitFor(); const list = await area(page.locator('[aria-label="Machines"]').last()); zoom(1.5, list); await click(check); await wait(700); const missing = page.getByText(/is not in the home folder/).first(); await missing.waitFor(); await wait(300); zoom(1.55, await area(page.locator('[aria-label="Machines"]').last())); await to(missing); await wait(3200) } },
  { do: async ({ page, click, type, wait, zoom, area, place }) => { const alerts = page.getByLabel('Add a channel to alerts'); const card = page.locator('.sf-slack'); zoom(); await place(card, 130); zoom(1.3, await area(card)); await click(alerts); await type('#alerts'); await click(page.getByRole('group', { name: 'alerts' }).getByRole('button', { name: 'Add', exact: true })); await page.getByRole('button', { name: 'Remove #alerts from alerts' }).waitFor(); await click(page.getByLabel('Add a channel to escalations')); await type('#escalations'); await click(page.getByRole('group', { name: 'escalations' }).getByRole('button', { name: 'Add', exact: true })) } },
  { do: async ({ page, click, to, wait, zoom, area }) => { zoom(); await wait(300); await page.evaluate(() => { document.scrollingElement.scrollTo(0, 0); document.querySelector('.sf-main')?.scrollTo(0, 0) }); await click(page.getByRole('link', { name: 'Autopilot', exact: true })); const levels = page.locator('.sf-choices').first(); await levels.waitFor(); zoom(1.4, await area(levels)); await wait(900); await to(levels.getByText('Ask me first', { exact: true })) } },
  { do: async ({ page, click, to, wait, zoom, area }) => { zoom(); await wait(500); await click(places(page).locator('.sf-place-work')); const pr = page.getByText('S2 Event readers').first(); await pr.waitFor(); await wait(500); zoom(1.25, await area(page.locator('main .sf-group').first())); await to(pr); await wait(2200) } },
] }
