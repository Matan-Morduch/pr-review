// Flow "A morning in the Inbox".
import { startFlow } from './scene.mjs'

const { page, scene, see, gone, go, api, finish } = await startFlow('morning')
const row = (text) => page.locator('[data-row]', { hasText: text }).first()
const count = async () => (await api('/inbox')).count

await page.addInitScript(() => {
  if (!localStorage.getItem('pr-review.inbox-visit')) localStorage.setItem('pr-review.inbox-visit', JSON.stringify({ seenAt: new Date(Date.now() - 10 * 3_600_000).toISOString(), awaySince: null }))
})

await scene('the Inbox has the one count', async () => {
  await go('/?at=inbox')
  await see('Blocked on you · most blocking first')
  const blocked = await count()
  if ((await page.locator('.sf-count').innerText()) !== String(blocked)) throw new Error('the sidebar count differs from the Inbox')
  if (!(await page.title()).startsWith(`(${blocked})`)) throw new Error(`the tab title is ${await page.title()}`)
})
await scene('while you were away', async () => {
  await see('While you were away')
  await see(/merged #14734/)
})
await scene('most blocking first', async () => {
  const first = await page.locator('[data-row]').first().innerText()
  if (!/Merge stopped · #14166 · blocks 4 PRs/.test(first)) throw new Error(`first row: ${first}`)
})
await scene('why is this here', async () => {
  await row('#14166').getByRole('button', { name: /^More for/ }).click()
  await page.getByRole('button', { name: 'Why is this here?' }).click()
  await see(/Here because the merge queue stopped/)
})
await scene('Resolve opens the PR on the stopped merge', async () => {
  await row('#14166').getByText('Resolve', { exact: true }).click()
  await page.waitForURL(/pr=.*14166/)
  await see(/Merge stopped/i)
})
await scene('you tell Claude how, and the queue takes over', async () => {
  await api('/merge-queue/retry?ref=14166', { hint: "Keep master's fallback and add a test for the missing method." })
})
await scene('the row is gone by itself', async () => {
  await go('/?at=inbox')
  await see('Blocked on you · most blocking first')
  await gone(/Merge stopped · #14166/)
})
await scene('snooze a row in New for you', async () => {
  await row('#13839').getByRole('button', { name: /^More for/ }).click()
  await page.getByRole('button', { name: 'Snooze: 1 hour' }).click()
  await see(/Snoozed: 1 hour/)
})
await scene('snoozed rows wait under Later', async () => {
  await see(/Later: \d+ snoozed/)
  await page.getByRole('button', { name: 'Show later' }).click()
  await see('Bring back')
})
await finish()
