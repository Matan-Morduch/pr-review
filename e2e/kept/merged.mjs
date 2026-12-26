// A merged or closed PR reads as finished: nothing asks to order, place, add, send, approve or update, and reading still works.
import { startFlow } from '../factory/scene.mjs'

const { page, scene, see, go, api, tick, finish } = await startFlow('merged')
const bar = page.getByRole('region', { name: 'State of this PR' })
const is = (found, wanted, what) => {
  if (JSON.stringify(found) !== JSON.stringify(wanted)) throw new Error(`${what}: expected ${JSON.stringify(wanted)}, found ${JSON.stringify(found)}`)
}
const ASKS = /reorder|place the new lines|regenerate|prepare the review|prepare again|request a change|send review|approve|check it first|merge when ready|stop merging|new commits landed|no longer in the diff|0\/0|needs \d+ answer/i
const asksNothing = async (what) => {
  const found = ASKS.exec(await page.locator('.app').innerText())
  if (found) throw new Error(`${what} still says "${found[0]}"`)
  is(await page.locator('.pending, .pill-pending').count(), 0, `${what}: attention dots`)
}
const before = await api('/review?ref=anchor-g/mono%2313837')

await scene('A merged PR with an old order has no reorder prompt, and says who merged it', async () => {
  await go('/?pr=13837&tab=changes&view=review')
  await see('testbody.Rule')
  await bar.filter({ hasText: 'Merged' }).filter({ hasText: 'by dana-dev 4 days ago · into master' }).waitFor()
  await page.waitForTimeout(2000)
  await asksNothing('#13837')
  const text = await page.locator('.app').innerText()
  if (/You read|Viewed, next step|\d+\/\d+ lines/.test(text)) throw new Error('#13837 still counts what you read')
})

await scene('A step without lines is passed by and says only "changed later"', async () => {
  is(await page.locator('.section-row').allInnerTexts().then((rows) => rows.map((row) => /changed later/.test(row))), [true, false], 'rows that changed later')
  await see('8 changed lines are in no step')
  await page.locator('.section-row', { hasText: 'reportBody' }).click()
  await see('none of its lines are in the final diff')
  await asksNothing('the step that changed later')
  await page.getByRole('button', { name: 'Next step', exact: true }).last().click()
  await see('tools/anchorlint/testbody/rule.go')
})

await scene('The request that never went out says so', async () => {
  await see('never sent: the PR was merged first')
})

await scene('The ⋯ menu and the palette offer no review either', async () => {
  await page.getByRole('button', { name: 'More about this PR' }).click()
  await see(/^Reload/)
  await asksNothing('the menu')
  await page.keyboard.press('Escape')
  await page.getByText('Open anything or run a command').first().click()
  await page.keyboard.type('reorder')
  await page.waitForTimeout(500)
  is(await page.getByText('Order or reorder the steps').count(), 0, 'reorder in the palette')
  await page.keyboard.press('Escape')
})

await scene('Replies and the old question of Claude can be read, and nothing waits for an answer', async () => {
  await go('/?pr=13838&tab=claude&show=cycles')
  await see('Are mocks generated files too?')
  await asksNothing('#13838')
  await go('/?pr=13838&tab=changes&view=files')
  await see('The first check is for the file')
  await asksNothing('the files of #13838')
})

await scene('Asking a question still works, also when the checkout is gone', async () => {
  const box = page.locator('.question-card .composer')
  await box.locator('textarea').fill('And for generated files?')
  await box.getByRole('button', { name: /^Ask now/ }).click()
  await see('And for generated files?')
  await page.waitForFunction(() => document.querySelectorAll('.question-card .chat-claude').length === 2, undefined, { timeout: 20_000 })
  const said = await page.locator('.question-card .chat-claude').last().innerText()
  if (/could not answer|no such file/i.test(said)) throw new Error(`Claude answered: ${said}`)
})

await scene('A closed PR says so', async () => {
  await go('/?pr=13836')
  await bar.filter({ hasText: 'without merging' }).waitFor()
  await asksNothing('#13836')
})

await scene('Next opens the PR above it', async () => {
  await go('/?pr=14734')
  await bar.filter({ hasText: 'on demo' }).waitFor()
  await bar.getByRole('button', { name: 'Next: #14736' }).click()
  await page.waitForURL(/14736/)
})

await scene('The timers start nothing on them and the Inbox does not name them', async () => {
  for (const timer of ['place-new-lines', 'pre-review', 'held-reviews', 'merge-queue']) await tick(timer)
  const inbox = await api('/inbox')
  const named = [...inbox.blocked, ...inbox.fresh].filter((row) => [13836, 13837, 13838, 14734].includes(row.pr?.number))
  is(named.map((row) => row.title), [], 'Inbox rows of finished PRs')
  const after = await api('/review?ref=anchor-g/mono%2313837')
  is(after.review.revision, before.review.revision, 'the stored review of #13837')
})

await finish()
