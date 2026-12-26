import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
const btn = (p, n) => p.getByRole('button', { name: n, exact: true }).first()
const sheet = (p) => p.getByRole('dialog', { name: 'Deploy to production' })
const change = (file, work) => fs.writeFileSync(file, JSON.stringify(work(JSON.parse(fs.readFileSync(file, 'utf8')))))
const fakeDeploy = (dir) => path.join(dir, 'deploy-fake.json')
// The made-up MacBook already has the anchor-deployment folder; the fake deploy command prints a little faster than usual.
const withMacBook = (dir) => {
  change(path.join(dir, 'data', 'machines.json'), (saved) => ({ ...saved, machines: [...saved.machines, { id: 'macbook', name: 'MacBook', host: 'macbook', useLast: true }] }))
  change(fakeDeploy(dir), (fake) => ({ ...fake, delayMs: 60 }))
}
const api = async (base, where, body) => (await fetch(`${base}/api${where}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})).json()
const idle = async (base) => { while ((await api(base, '/deploy')).running) await new Promise((done) => setTimeout(done, 150)) }
// Nothing is deployed unless this is a sandbox and the folder it deploys from is inside it, where yarn, gh and ssh are fakes.
const onlyInSandbox = async (base, dir) => {
  const { sandbox } = await api(base, '/sandbox'), { settings } = await api(base, '/deploy')
  if (sandbox !== true || !settings?.path.startsWith(`${dir}/`)) throw new Error('This is not the sandbox: nothing is deployed')
}
// Two more commits passed their tests, and then somebody froze deploys.
const freeze = async (base, dir) => {
  change(fakeDeploy(dir), (fake) => ({ ...fake, delayMs: 10, commits: fake.commits.map((commit) => ({ ...commit, failedE2e: false })) }))
  await api(base, '/deploy/refresh', { force: false }); await idle(base)
  const clone = path.join(dir, 'freeze-clone'), git = (...words) => execFileSync('git', ['-c', 'user.name=S', '-c', 'user.email=s@example.com', ...words], { stdio: 'ignore' })
  git('clone', '-q', '-b', 'production', path.join(dir, 'origin', 'anchor-deployment.git'), clone)
  fs.writeFileSync(path.join(clone, 'deploy-settings.json'), `${JSON.stringify({ deployFreeze: true }, null, 4)}\n`)
  git('-C', clone, 'commit', '-qam', 'freeze deploys: sandbox'); git('-C', clone, 'push', '-q', 'origin', 'production')
  await api(base, '/deploy/refresh', { force: false }); await idle(base)
}
let frozen = null
export default { prepare: withMacBook, start: '/?at=work', steps: [
  { do: async ({ page, click, to, wait }) => { await wait(200); await click(page.locator('.sf-place-deploy')); const first = page.getByText('1. Choose a machine'); await first.waitFor(); await wait(400); await to(first) } },
  { do: async ({ page, click, to, wait, zoom, area }) => { const machine = page.getByLabel('Machine', { exact: true }); zoom(1.25, await area(page.locator('.sf-deploy-setup'))); await click(machine); await machine.selectOption('MacBook'); const folder = page.locator('.sf-deploy-setup-folder code').first(); await folder.waitFor(); await wait(500); await to(folder); await wait(1300); await click(btn(page, 'Check')); await page.getByText('Not checked yet').waitFor() } },
  { do: async ({ page, click, zoom, wait, area }) => { const b = await area(btn(page, 'Refresh')); zoom(1.28, { ...b, x: 280, width: 1000 }); await wait(1300); await click(btn(page, 'Refresh')); await wait(1500) } },
  { do: async ({ page, to, zoom, wait, area }) => { const list = page.getByRole('list', { name: 'Commits that wait for production' }); await list.waitFor(); zoom(1.28, await area(list)); await to(list.locator('li').nth(2)); await wait(1200); await to(page.locator('.sf-deploy-yours').first()) } },
  { do: async ({ page, click, to, zoom, wait, area, base, dir }) => { await onlyInSandbox(base, dir); await click(btn(page, 'Deploy…')); const list = sheet(page).getByRole('list', { name: 'Commits that will deploy' }); await list.waitFor(); await wait(200); zoom(1.35, await area(list)); await to(list.locator('li').first()); await wait(900); await to(list.locator('li').last()) } },
  { do: async ({ page, click, type, zoom, wait, area, base, dir }) => { const word = sheet(page).getByLabel('Type deploy to confirm'); zoom(1.5, await area(word)); await click(word); await wait(300); await type('deploy'); await wait(1700); await onlyInSandbox(base, dir); await click(sheet(page).getByRole('button', { name: 'Deploy 4 commits' })); await sheet(page).waitFor({ state: 'hidden' }); zoom(); await wait(1500) } },
  { do: async ({ page, click, to, zoom, wait, area, base, dir }) => { await page.getByText(/^In production since .* The servers may need/).waitFor({ timeout: 30000 }); await wait(900); await click(page.getByRole('navigation', { name: 'Places' }).getByText('Return an ad-hoc invoice', { exact: true }).first()); const chip = page.locator('main .sf-deploy-chip').first(); await chip.waitFor(); await wait(400); zoom(1.7, await area(chip)); await to(chip); frozen = freeze(base, dir); await wait(1800) } },
  { do: async ({ page, click, to, zoom, wait, area }) => { zoom(); await frozen; await click(page.locator('.sf-place-deploy')); const banner = page.getByText('Deploy freeze is on.').first(); await banner.waitFor(); const off = btn(page, 'Deploy…'); await wait(300); zoom(1.28, { ...(await area(off)), x: 780, width: 480 }); await to(off); await wait(3000) } },
] }
