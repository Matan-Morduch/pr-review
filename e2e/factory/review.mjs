// Flow "Review a PR with Claude": one free session is picked, the order, two verbs, send, replies, the next order with Undo.
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { startFlow } from './scene.mjs'

const root = process.env.E2E_SANDBOX
if (!root) throw new Error('This flow starts #14737 from nothing, so it needs the sandbox folder: E2E_SANDBOX')
rmSync(path.join(root, 'data', 'anchor-g__mono__14737.review.json'), { force: true })
writeFileSync(path.join(root, 'data', 'order-log.json'), JSON.stringify({ entries: [] }))

const { page, scene, see, go, api, finish } = await startFlow('review')
const bar = page.getByRole('region', { name: 'State of this PR' })
const button = (name, where = page) => where.getByRole('button', { name, exact: true }).first()
const chip = page.locator('.pr-chip > button')
const says = async (where, wanted) => {
  await where.filter({ hasText: wanted }).first().waitFor({ timeout: 15_000 })
}
const review = async () => (await api('/review?ref=anchor-g/mono%2314737')).review
const is = (found, wanted, what) => {
  if (found !== wanted) throw new Error(`${what}: expected ${wanted}, found ${found}`)
}

await scene('Opens on Changes, with the files to read and one main action', async () => {
  await go('/?pr=14737')
  await see('Part 3 of 7')
  await see('Next: #14738')
  await says(bar, 'Not prepared yet')
  for (const tab of ['Changes', 'Claude', 'GitHub']) await button(tab).waitFor()
  await see('services/returns/handler.go')
  is(await page.locator('.sf-btn.primary, .btn-primary').count(), 1, 'blue buttons on the page')
})

await scene('Order the review picks the one free session of this PR by itself', async () => {
  await button('Prepare the review', bar).click()
  await says(chip, 'Claude · dev-vm')
  await says(bar, 'Claude prepares the review')
  const { target } = await review()
  if (!target?.worktree.endsWith('/wt/14737') || !target.started) throw new Error(`Took ${JSON.stringify(target)}`)
})

await scene('The steps are there, callers first', async () => {
  await says(bar, 'Step 1 of 6')
  for (const step of ['POST /returns route', 'ReturnHandler.Handle', 'returnInvoice', 'ledger.Reverse', 'emailReturned', 'returnFixtures']) await page.locator('.section-row', { hasText: step }).first().waitFor()
  await says(chip, 'free · 23%')
})

await scene('Viewed, next step walks on, and so does j', async () => {
  await button('Viewed, next step', bar).click()
  await says(bar, 'Step 2 of 6')
  await page.locator('.section-title').click()
  await page.keyboard.press('j')
  await says(bar, 'Step 3 of 6')
})

const line = page.locator('.diff-row.diff-add', { hasText: 'ledger.Reverse(ctx, inv.ID)' }).first()
await scene('A box on a line has exactly Ask now and Request a change', async () => {
  await line.hover()
  await page.keyboard.press('c')
  const box = page.locator('.inline-comments .composer')
  await box.locator('textarea').fill('Wrap this error with the invoice id so the log says which one failed.')
  is((await box.locator('.btn').allInnerTexts()).map((text) => text.replace(/\s*[⌘⌥]↵$/, '')).join(' | '), 'Ask now | Request a change', 'buttons')
  await box.getByRole('button', { name: /^Request a change/ }).click()
  await says(bar, 'Ready to send')
  await says(bar, '1 request')
})

await scene('Ask now answers at once and adds nothing', async () => {
  await line.hover()
  await page.keyboard.press('q')
  const box = page.locator('.inline-comments > .composer')
  await box.locator('textarea').fill('Does ledger.Reverse retry on a timeout?')
  await button(/^Ask now( [⌘⌥]↵)?$/, box).click()
  await see('It fails fast; the caller retries through the job queue')
  is((await review()).cycles.at(-1).comments.length, 1, 'requests')
})

await scene('Send review: Claude works, the steps stay readable', async () => {
  await button('Send review (1)', bar).click()
  await says(bar, 'Claude is working')
  await page.locator('.section-row', { hasText: 'returnInvoice' }).first().waitFor()
})

await scene('A question while Claude works is answered by a copy, in the same thread', async () => {
  const thread = page.locator('.question-card .composer')
  await thread.locator('textarea').fill('And does it retry on a timeout of the email?')
  await button(/^Ask now( [⌘⌥]↵)?$/, thread).click()
  await see('answered on the side')
  await says(page.locator('.question-card'), 'And does it retry')
})

await scene('Replies to read, with the answer on the line', async () => {
  await says(bar, 'Replies to read')
  await says(bar, 'Claude did 1 of 1')
  await see(/new lines? placed in the steps\./)
  await button('Undo').waitFor()
})

let steps = 0
await scene('Read replies: the steps you had stay, the new lines have a place in them', async () => {
  await button('Read replies', bar).click()
  await see('Wrapped with')
  await button('Changes').click()
  await says(bar, 'Round 2')
  await page.locator('.section-row', { hasText: 'return_test (new)' }).waitFor()
  await page.locator('.section-row', { hasText: 'ReturnHandler.Handle' }).waitFor()
  // The app opens the steps it cannot fold a moment later, so the count is taken once it stands still.
  for (let same = 0; same < 4; ) {
    const now = await page.locator('.section-row').count()
    same = now === steps ? same + 1 : 0
    steps = now
    await page.waitForTimeout(250)
  }
})

const pushed = (name, lines) => {
  const file = path.join(root, 'world.json')
  const world = JSON.parse(readFileSync(file, 'utf8'))
  const pr = world.prs.find((candidate) => candidate.number === 14737)
  pr.files.push({ path: `services/returns/${name}.go`, status: 'added', patch: `@@ -0,0 +1,${lines.length} @@\n${lines.map((text) => `+${text}`).join('\n')}`, content: lines.join('\n') })
  pr.sha = `${'abcdef0123456789'.repeat(3).slice(0, 39)}${name.length % 10}`
  writeFileSync(`${file}.flow.tmp`, JSON.stringify(world))
  renameSync(`${file}.flow.tmp`, file)
}
await scene('Commits land: the new lines get a place by themselves', async () => {
  pushed('reason', ['package returns', '', 'const ReasonDuplicate = "duplicate"'])
  await page.locator('.section-title').click()
  await page.keyboard.press('r')
  await see('3 new lines placed in the steps.')
  await page.locator('.section-row', { hasText: 'reason (new)' }).waitFor()
  is(await page.locator('.section-row').count(), steps + 1, 'steps')
})

await scene('Undo puts the order back, and it is in the log', async () => {
  await button('Undo').click()
  await page.locator('.section-row', { hasText: 'reason (new)' }).waitFor({ state: 'hidden', timeout: 10_000 })
  await page.locator('.section-row', { hasText: 'return_test (new)' }).waitFor()
  const { events } = await api('/events?types=order.applied&pr=anchor-g/mono%2314737')
  is(events.length, 2, 'orders in the log')
  if (!events.at(-1).undoneAt) throw new Error('The log does not say that it was undone')
  await see('New commits since the steps were made')
})

await scene('Prepare again… offers the new lines, everything or a new conversation', async () => {
  await button('Prepare again…', bar).click()
  for (const choice of ['New lines only', 'Everything', 'Everything, in a new conversation']) await page.getByText(choice, { exact: true }).waitFor()
  await page.getByText('New lines only', { exact: true }).click()
  await button('Prepare again').click()
  await page.locator('.section-row', { hasText: 'reason (new)' }).waitFor()
})

await scene('Every step viewed: approve and merge is one split button', async () => {
  for (let step = 0; step <= steps; step += 1) {
    await bar.getByRole('button', { name: /next step$/i }).click()
    await page.waitForTimeout(150)
  }
  await says(bar, `All ${steps + 1} steps viewed`)
  await page.getByRole('button', { name: 'Other ways to approve' }).click()
  await see('Approve only')
  await page.keyboard.press('Escape')
  await button('Approve and merge', bar).click()
  await says(bar, 'Merging')
  await button('Stop merging', bar).click()
  await says(bar, 'Merge when ready')
  if (!(await review()).approval) throw new Error('Stop merging took the approval away')
})

await finish()
