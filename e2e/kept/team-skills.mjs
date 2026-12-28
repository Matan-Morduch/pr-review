// The team's Claude skills: the hourly look updates every machine, and Settings says which version each has.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { startFlow } from '../factory/scene.mjs'

const ID = 'leeor-perform-code-review@dev-claude-plugins'
const put = (host, name, value) => {
  const folder = path.join(process.env.E2E_SANDBOX, 'home', host, '.claude', 'plugins')
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(folder, name), JSON.stringify(value))
}
for (const host of ['dev-vm', 'homebox']) {
  put(host, 'known_marketplaces.json', { 'dev-claude-plugins': { autoUpdate: true } })
  put(host, 'installed_plugins.json', { version: 2, plugins: { [ID]: [{ scope: 'user', version: '0.1.0' }] } })
  put(host, 'newest.json', { [ID]: '0.2.0' })
}

const { page, scene, see, go, tick, finish } = await startFlow('kept-team-skills')
const row = (host) => page.locator(`[data-row="skills:${host}"]`)

await scene('Before the first look Settings says that nothing was checked', async () => {
  await go('/?at=settings&section=connections')
  await see('not checked yet', row('dev-vm'))
})
await scene('The hourly look updates every machine by itself, and says what changed', async () => {
  await tick('team-skills')
  await see('newest versions', row('dev-vm'))
  await see('leeor-perform-code-review 0.1.0 → 0.2.0', row('dev-vm'))
  await see('newest versions', row('homebox'))
})
await scene('Update now looks at once, and a list that cannot be read says why', async () => {
  put('dev-vm', 'newest.json', { [ID]: '0.3.0' })
  put('homebox', 'newest.json', { fails: 'Permission denied' })
  await page.getByRole('button', { name: 'Update now' }).click()
  await see('leeor-perform-code-review 0.2.0 → 0.3.0', row('dev-vm'))
  await see('not updated', row('homebox'))
  await see('dev-claude-plugins: Permission denied', row('homebox'))
})
await finish()
