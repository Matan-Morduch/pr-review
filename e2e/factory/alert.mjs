import { answers, json } from '../answers.mjs'
import { startFlow } from './scene.mjs'

const found = { alert: { summary: 'The bank form drops a leading 0.', why: 'The form sends the routing number as a number.', confidence: 'sure', timeline: [], cause: '', checked: '', next: 'nothing', reply: 'Fixed: the form keeps the leading 0 now.', slug: 'routing', actions: [], evidence: [], notChecked: '' } }
answers([
  { match: 'Step: investigate and assess', delayMs: 1500, text: json('Found it.', found) },
  { match: 'Send the reply|Post exactly|reply in the (alert )?thread', text: json('Posted.', { done: true }) },
])
const { page, scene, see, go, api, finish } = await startFlow('alert')
const next = page.locator('.sf-next')
const dialog = page.getByRole('dialog')

await scene('A new alert is a bug item before any ticket exists', async () => {
  const { items } = await api('/items')
  const alert = items.find((item) => item.id.startsWith('bug:alert:'))
  await go(`/?item=${encodeURIComponent(alert.id)}`)
  await see(/no ticket yet/)
  await see(/from Slack #production/)
})
await scene('Investigating, read-only', async () => {
  await next.getByRole('button', { name: 'Investigate' }).click()
  await see(/investigate, read-only/, next)
})
await scene('Claude says what it is, and you decide', async () => {
  await page.getByRole('button', { name: 'Hand over' }).waitFor({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Fix it here' }).waitFor()
  await see('confident')
})
await scene('The Close sheet: one row per write, the reply drafted', async () => {
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name: 'Close…' }).click()
  await see('Reply in the alert thread', dialog)
  await see('Archive the item', dialog)
})
await scene('Each write shows its result, and the item is archived', async () => {
  await dialog.getByRole('button', { name: 'Close it' }).click()
  await dialog.getByText('Posted', { exact: true }).waitFor({ timeout: 30_000 })
  await dialog.getByRole('button', { name: 'Finish' }).click({ timeout: 15_000 })
  await see('Closed', next)
})
await finish()
