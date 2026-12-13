import { startFlow } from './scene.mjs'

const { page, scene, see, go, gone, api, finish } = await startFlow('stack')
const next = page.locator('.sf-next')
const stack = page.getByRole('region', { name: 'Stack' })

await scene('The track counts where the 7 PRs are', async () => {
  await go('/?item=feature:ANCR-5737')
  await page.locator('.sf-track li[aria-current]').getByText('Review').waitFor()
  await see('Stack · 7 PRs')
})
await scene('S4 is behind its parent', async () => {
  await stack.locator('[data-row$="#14738"]').getByText('Behind', { exact: true }).waitFor()
})
await scene('A filter hangs a PR under the nearest one shown, and survives a reload', async () => {
  await stack.getByRole('button', { name: /^Waiting/ }).click()
  await gone('S1 Story 1 test and the return', stack)
  await page.reload()
  await see('S5 Return emails', stack)
  await gone('S1 Story 1 test and the return', stack)
  await stack.getByRole('button', { name: /^All/ }).click()
})
await scene('Tickets and By stage', async () => {
  await stack.getByRole('switch').click()
  await see(/ANCR-5790/, stack)
  await stack.getByRole('switch').click()
  await stack.getByRole('button', { name: 'By stage' }).click()
  await see(/^Ship/, stack)
  await stack.getByRole('button', { name: 'Tree' }).click()
})
await scene('Two PRs that do not need each other', async () => {
  await see('Review side by side:', stack)
})
await scene('Update the stack shows the plan first', async () => {
  await stack.getByRole('button', { name: 'Update the stack…' }).click()
  await see(/Starts \d CI runs/, page.getByRole('dialog'))
  await page.getByRole('dialog').getByRole('button', { name: /^Update \d PRs/ }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
})
await scene('Next opens the PR that blocks the most', async () => {
  await next.getByRole('link').click()
  await page.waitForURL(/pr=/)
  const { item } = await api('/item?id=feature:ANCR-5737')
  if (item.rows.length !== 7) throw new Error(`${item.rows.length} rows`)
})
await finish()
