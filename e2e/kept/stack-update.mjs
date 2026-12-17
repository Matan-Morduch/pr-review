// Update the stack never ends in silence: a busy session says what the update waits for, and a refused start says why.
import { answers, json } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

answers([
  { match: '^HOLD the session', delayMs: 60_000, text: 'ok' },
  { match: '^Restack these stacked PR branches', delayMs: 1500, text: json('Done.', { results: [14738, 14739].map((pr) => ({ pr, status: 'restacked', note: '' })) }) },
])
const { page, scene, see, go, api, finish } = await startFlow('kept-stack-update')
const REF = 'anchor-g/mono#14737'
const dialog = page.getByRole('dialog')
const { review } = await api(`/review?ref=${encodeURIComponent(REF)}`)
const openSheet = async () => {
  await go('/?item=feature:ANCR-5737')
  await page.getByRole('button', { name: 'Update the stack…' }).first().click()
  await see('Runs in the session of #14737', dialog)
}
await api('/hub?fresh=1')

await scene('The session of the parent is busy: the sheet says the update waits, and for what', async () => {
  const { cwd, sessionId } = review.target
  await api(`/claude/run?ref=${encodeURIComponent(REF)}`, { kind: 'chat', prompt: 'HOLD the session', path: cwd, sessionId, resume: true })
  await openSheet()
  await dialog.getByRole('button', { name: 'Update 2 PRs' }).click()
  await see(/Waits for "Your message" on #14737 to end/, dialog)
  if ((await dialog.getByRole('button', { name: /^Update/ }).count()) > 0) throw new Error('A waiting update still offers Update')
})
await scene('Opened again, the sheet still shows the wait, and Stop waiting takes it off', async () => {
  await dialog.getByRole('button', { name: 'Close' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Update the stack…' }).first().click()
  await see(/Waits for "Your message" on #14737 to end/, dialog)
  await dialog.getByRole('button', { name: 'Stop waiting' }).click()
  await dialog.getByRole('button', { name: 'Update 2 PRs' }).waitFor()
  await api(`/claude/stop?ref=${encodeURIComponent(REF)}`, {})
  await dialog.getByRole('button', { name: 'Cancel' }).click()
})
await scene('A start the server refuses is said in the sheet, in plain words', async () => {
  await page.route('**/api/claude/run?**', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Claude is already working on this PR' }) }))
  await openSheet()
  await dialog.getByRole('button', { name: 'Update 2 PRs' }).click()
  await see('Claude is already working on this PR', dialog)
  await page.unroute('**/api/claude/run?**')
})
await scene('A free session: progress, then the result, in the sheet', async () => {
  await dialog.getByRole('button', { name: 'Update 2 PRs' }).click()
  await see(/Updating the stack in the session of #14737|Done\./, dialog)
  await see('Done. #14738 rebased and pushed. #14739 rebased and pushed.', dialog)
})
await finish()
