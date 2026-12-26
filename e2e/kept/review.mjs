import { rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, changeWorld } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const data = (name) => path.join(process.env.E2E_SANDBOX, 'data', name)
rmSync(data('anchor-g__mono__14737.review.json'), { force: true })
writeFileSync(data('order-log.json'), JSON.stringify({ entries: [] }))
answers([{ match: '^Review cycle .*#14737.*Return the reason', make: 'review', text: 'All done.', reply: 'The page is built in #14738, so it belongs there.', summary: 'One request belongs in #14738.' }])
const { page, scene, see, go, api, finish } = await startFlow('kept-review')
const bar = page.getByRole('region', { name: 'State of this PR' })
const button = (name, where = page) => where.getByRole('button', { name, exact: true }).first()

await scene('A request that belongs to another PR is moved there with its reply', async () => {
  await go('/?pr=14737')
  await button('Prepare the review', bar).click()
  await bar.getByText('Step 1 of 6').waitFor({ timeout: 30_000 })
  await page.locator('.section-row', { hasText: 'returnInvoice' }).first().click()
  await page.locator('.diff-row.diff-add', { hasText: 'ledger.Reverse(ctx, inv.ID)' }).first().hover()
  await page.keyboard.press('c')
  const box = page.locator('.inline-comments .composer')
  await box.locator('textarea').fill('Return the reason to the page too.')
  await box.getByRole('button', { name: /^Request a change/ }).click()
  await button('Send review (1)', bar).click()
  await button('Read replies', bar).click({ timeout: 30_000 })
  await bar.getByText(/Round 2 · Step \d of 6/).waitFor({ timeout: 10_000 })
  const more = page.getByRole('button', { name: 'More about this comment' }).first()
  await button('Changes').click()
  await page.getByRole('button', { name: /^2\s*Done$/ }).first().click()
  await more.click()
  await page.getByRole('button', { name: 'Move to #14738' }).click()
  await see(/Carried to #14738|is in the open review of #14738|#14738/)
})
await scene('The request waits in the open review of that PR', async () => {
  await go('/?pr=14738')
  await bar.getByText('1 request').waitFor()
  await button('Send review (1)', bar).waitFor()
})
await scene('Files that build test data can be marked viewed from the strip', async () => {
  changeWorld((world) => {
    const pr = world.prs.find((candidate) => candidate.number === 14737)
    pr.files.push({ path: 'services/billing/price_builder.go', status: 'added', patch: '@@ -0,0 +1,2 @@\n+package billing\n+type PriceBuilder struct{}', content: 'package billing\ntype PriceBuilder struct{}' })
    pr.updatedAt = new Date().toISOString()
  })
  await go('/?at=settings&section=review')
  await page.getByRole('button', { name: 'Turn on: Files that build test data' }).click()
  await page.getByRole('button', { name: 'Turn off: Files that build test data' }).waitFor()
  // The app keeps what GitHub said about a PR for a few seconds, so the new file shows once that has passed.
  const pending = async () => (await api(`/pr?ref=${encodeURIComponent('anchor-g/mono#14737')}`)).skipPending.some((file) => file.path === 'services/billing/price_builder.go')
  for (let tries = 0; tries < 40 && !(await pending()); tries += 1) await page.waitForTimeout(250)
  await go('/?pr=14737')
  await bar.getByRole('button', { name: /^\d+ more/ }).click()
  await see(/Files that build test data can skip review/)
  await see('services/billing/price_builder.go')
  await button('Mark them viewed').click()
  await page.getByText(/Files that build test data can skip review/).waitFor({ state: 'hidden' })
})
await scene('The feedback report of a review is one click', async () => {
  await button('Claude').click()
  await page.getByRole('button', { name: /^Rounds/ }).click()
  await button('Write the report').click()
  await page.locator('.feedback-result').waitFor()
})
await finish()
