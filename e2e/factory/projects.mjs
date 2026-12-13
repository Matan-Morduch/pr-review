// Flow "Projects and the stack tree". The item page part comes with the item page.
import { startFlow } from './scene.mjs'

const { page, scene, see, go, api, finish } = await startFlow('projects')
const row = (text) => page.locator('[data-row]', { hasText: text }).first()

await scene('Work › Projects: one row per project, yours on top', async () => {
  await go('/?at=work')
  await page.getByRole('button', { name: 'Projects', exact: true }).click()
  await row('ANCR-5737').waitFor()
  const first = await page.locator('[data-row]').first().innerText()
  if (!/ANCR-8725[\s\S]*You/.test(first)) throw new Error(`first row: ${first}`)
})
await scene('the colour bar says the stack in words too', async () => {
  const bar = await row('ANCR-5737').locator('.sf-prbar').getAttribute('aria-label')
  if (!/1 merged/.test(bar ?? '')) throw new Error(`bar: ${bar}`)
})
await scene('waiting on others, and finished projects fold', async () => {
  await see(/Waiting on others · 1/)
  await see('1 finished')
  await page.getByRole('button', { name: 'Show', exact: true }).click()
  await see(/ANCR-7001/)
})
await scene('New… › Feature › I already work on it', async () => {
  await page.getByRole('button', { name: 'New…' }).click()
  await page.getByRole('textbox', { name: 'Ticket' }).fill('ANCR-9301')
  await page.getByText('I already work on it').click()
  await see('Track ANCR-9301')
})
await scene('the machine is picked for you', async () => {
  await see(/least busy · picked for you/)
})
await scene('tracking needs no planning run', async () => {
  await page.getByRole('button', { name: 'Track ANCR-9301' }).click()
  await page.waitForURL(/item=feature/)
  const { projects } = await api('/hub')
  if (!projects.some((project) => project.ticket === 'ANCR-9301')) throw new Error('ANCR-9301 is not tracked')
})
await scene('a pinned project opens into its PR tree', async () => {
  await page.getByRole('button', { name: 'Show the PRs of ANCR-5737' }).click()
  await see(/#14738 S4/)
})
await scene('Work › Pull requests, and a loose PR joins a project', async () => {
  await go('/?at=work&view=pulls')
  await see(/Not in a project · 1 open/)
  await page.getByRole('button', { name: 'Add #14700 to a project' }).click()
  await page.getByRole('button', { name: /^ANCR-6668/ }).click()
  await see('#14700 is in ANCR-6668 now.')
  await page.getByText(/Not in a project/).waitFor({ state: 'hidden' })
})
await scene('teammates that wait for your review', async () => {
  await see(/Asked to review you · 1/)
  await see(/#14810/)
})
await finish()
