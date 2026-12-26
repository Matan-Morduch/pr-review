// A whole review on a phone, with taps only: the next action is always on screen, and nothing is wider than the screen.
import { rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { startFlow } from '../factory/scene.mjs'

const root = process.env.E2E_SANDBOX
if (!root) throw new Error('This flow starts #14737 from nothing, so it needs the sandbox folder: E2E_SANDBOX')
rmSync(path.join(root, 'data', 'anchor-g__mono__14737.review.json'), { force: true })
writeFileSync(path.join(root, 'data', 'order-log.json'), JSON.stringify({ entries: [] }))

const { page, scene: plain, see, go, api, finish } = await startFlow('phone-review', { width: 390, height: 844, touch: true })
const bar = page.getByRole('region', { name: 'State of this PR' })
const button = (name, where = page) => where.getByRole('button', { name, exact: true }).first()
const says = (where, wanted) => where.filter({ hasText: wanted }).first().waitFor({ timeout: 15_000 })
const review = async () => (await api('/review?ref=anchor-g/mono%2314737')).review
const is = (found, wanted, what) => {
  if (found !== wanted) throw new Error(`${what}: expected ${wanted}, found ${found}`)
}
const fits = async () => {
  is(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, 'px too wide')
  const box = await bar.boundingBox()
  if (!box || Math.round(box.y + box.height) !== 844) throw new Error(`The state bar ends at ${box?.y} + ${box?.height}, not at the bottom`)
  const cut = await bar.locator('button').evaluateAll((all) => all.filter((one) => one.offsetParent && (one.getBoundingClientRect().right > window.innerWidth || one.getBoundingClientRect().left < 0)).map((one) => one.textContent))
  is(cut.join(', '), '', 'buttons off the edge')
}
const scene = (title, work) => plain(title, async () => {
  await work()
  await fits()
})

await scene('The first screen has the title, the files and the one action', async () => {
  await go('/?pr=14737')
  await says(bar, 'Not prepared yet')
  await button('Prepare the review', bar).tap()
  await says(bar, 'Step 1 of 6')
})

await scene('Viewed, next step is in the bar only, and opens the next step at its top', async () => {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  is(await page.getByRole('button', { name: 'Viewed, next step', exact: true }).filter({ visible: true }).count(), 1, 'next step buttons')
  await button('Viewed, next step', bar).tap()
  await says(bar, 'Step 2 of 6')
  await page.waitForTimeout(400)
  const head = await page.locator('.section-head').boundingBox()
  if (!head || head.y < 0 || head.y > 400) throw new Error(`The step starts at ${head?.y}`)
})

await scene('The list of steps opens, and a step in it opens its code', async () => {
  await button('Show sidebar').tap()
  await page.locator('.section-row', { hasText: 'returnInvoice' }).first().tap()
  await says(bar, 'Step 3 of 6')
  await page.locator('.diff-row.diff-add', { hasText: 'ledger.Reverse(ctx, inv.ID)' }).first().waitFor()
  await page.waitForTimeout(400)
  const head = await page.locator('.section-head').boundingBox()
  if (!head || head.y < 0 || head.y > 400) throw new Error(`The step starts at ${head?.y}`)
})

const box = page.locator('.inline-comments .composer')
await scene('A tap on a line offers the comment button, and the box has the width of the screen', async () => {
  const line = page.locator('.diff-row.diff-add', { hasText: 'ledger.Reverse(ctx, inv.ID)' }).first()
  await line.locator('.code').tap()
  await line.locator('.add-comment').tap()
  const area = await box.locator('textarea').boundingBox()
  if (!area || area.width < 320) throw new Error(`The box is ${area?.width} px wide`)
  await box.locator('textarea').fill('Wrap this error with the invoice id so the log says which one failed.')
  await page.waitForTimeout(200)
  const add = await box.getByRole('button', { name: /^Request a change/ }).boundingBox()
  const foot = await bar.boundingBox()
  if (add.y + add.height > foot.y) throw new Error('The bar covers the buttons of the box')
})

await scene('A tap on a name in the picked line opens what it points to, and Back returns', async () => {
  const name = page.locator('.diff-row[data-tapped] .drill', { hasText: 'Reverse' }).first()
  await name.tap()
  await page.locator('.back-chip').waitFor()
  await says(page.locator('.section-title'), 'ledger.Reverse')
  await page.locator('.back-chip').tap()
  await says(page.locator('.section-title'), 'returnInvoice')
})

await scene('The request is counted and sent from the bar', async () => {
  await box.getByRole('button', { name: /^Request a change/ }).tap()
  await says(bar, '1 request')
  await button('Send review (1)', bar).tap()
  await says(bar, 'Replies to read')
  is((await review()).cycles.flatMap((cycle) => cycle.comments).length, 1, 'requests')
})

await scene('Read replies, then back to the steps', async () => {
  await button('Read replies', bar).tap()
  await see('Wrapped with')
})

await scene('In the conversation the box to write is above the bar', async () => {
  await button('Claude').tap()
  await button('Conversation').tap()
  const area = page.locator('.console-input')
  await area.waitFor()
  const [write, foot] = [await area.boundingBox(), await bar.boundingBox()]
  if (write.y + write.height > foot.y + 1) throw new Error('The bar covers the box')
})

await scene('Change in the session panel can be taken back', async () => {
  await says(bar, 'In review')
  const { target } = await review()
  await page.locator('.pr-chip > button').tap()
  await button('Change').tap()
  await button(`Keep conversation ${target.sessionId.slice(0, 8)}`).tap()
  await says(page.locator('.pr-chip > button'), 'free')
  for (let tries = 0; tries < 20 && (await review()).target?.sessionId !== target.sessionId; tries += 1) await page.waitForTimeout(250)
  is((await review()).target?.sessionId, target.sessionId, 'session')
  await page.locator('.pr-chip > button').tap()
})

await scene('A first check by Claude that you ask for says how it ended, also when it found nothing', async () => {
  await button('Changes').tap()
  await button('More about this PR').tap()
  await button('Let Claude check it first').tap()
  const note = page.getByRole('region', { name: 'Everything else about this PR' }).getByRole('listitem').filter({ hasText: /checks it first|found nothing/ })
  await button('Stop', note).waitFor()
  await button('Stop', note).waitFor({ state: 'hidden' })
  await button('Hide', note).tap()
  await note.waitFor({ state: 'hidden' })
})

await scene('Every step viewed: approve from the split button, whose menu opens on the screen', async () => {
  await button('Changes').tap()
  await says(bar, 'In review')
  for (let step = 0; step < 12 && !(await bar.innerText()).includes('steps viewed'); step += 1) {
    await button('Viewed, next step', bar).tap()
    await page.waitForTimeout(400)
  }
  await page.getByRole('button', { name: 'Other ways to approve' }).tap()
  const menu = await bar.locator('.sf-menu-list').boundingBox()
  if (!menu || menu.x < 0 || menu.x + menu.width > 390 || menu.y < 0 || menu.y + menu.height > 844) throw new Error(`The menu is at ${JSON.stringify(menu)}`)
  await bar.getByRole('button', { name: /Approve only/ }).tap()
  await says(bar, 'Approved')
  for (let tries = 0; tries < 20 && !(await review()).approval; tries += 1) await page.waitForTimeout(250)
  if (!(await review()).approval) throw new Error('Not approved')
})

await scene('Then Merge when ready: nothing on the page still says it is not in the queue', async () => {
  await page.getByText(/not in the merge queue/).first().waitFor()
  await bar.getByRole('button', { name: 'Merge when ready' }).first().tap()
  await says(bar, 'Merging')
  await page.waitForTimeout(500)
  if (await page.getByText(/not in the merge queue/).count()) throw new Error('"not in the merge queue" is still on the page beside "Merging"')
})
await finish()
