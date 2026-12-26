// Flow "Ship a stack": one scene here for each scene of the flow player.
import { answers, changeData, changeWorld, json } from '../answers.mjs'
import { startFlow } from './scene.mjs'

answers([{ match: '^Restack these stacked PR branches', delayMs: 5000, text: json('Done.', { results: [14738, 14739].map((pr) => ({ pr, status: 'restacked', note: '' })) }) }])
// S3 is in review with nothing asked, as at the start of the flow; S2 has its checks running in the queue.
changeData('anchor-g__mono__14737.review.json', (review) => {
  review.cycles = review.cycles.slice(0, 1).map((cycle) => ({ ...cycle, sections: cycle.sections.map((section) => ({ ...section, kind: 'code' })), comments: [], replies: [], sentAt: null, finishedAt: null, summary: null }))
  review.questions = []
})
const { page, scene, see, go, api, tick, finish } = await startFlow('stack')
const next = page.locator('.sf-next')
const stack = page.getByRole('region', { name: 'Stack' })
const dialog = page.getByRole('dialog')
const timeline = page.getByRole('list', { name: 'Timeline' })
const row = (number) => stack.locator(`[data-row$="#${number}"]`)
const track = (stage) => page.locator('.sf-track li', { hasText: stage })
const until = async (what, check) => {
  for (let tries = 0; tries < 80; tries += 1) {
    if (await check()) return
    await page.waitForTimeout(250)
  }
  throw new Error(`Did not happen: ${what}`)
}
await api('/hub?fresh=1')

await scene('7 PRs: the track counts where they are, the feature sits at its earliest open stage', async () => {
  await go('/?item=feature:ANCR-5737')
  await see('Stack · 7 PRs')
  await track('Review').getByText('5').waitFor()
  await track('Ship').getByText('1').waitFor()
  await page.locator('.sf-track li[aria-current]').getByText('Review').waitFor()
})
await scene('S4 is behind its parent, and Next says so', async () => {
  await row(14738).getByText('Behind', { exact: true }).waitFor()
  await see(/behind its parent/, row(14738))
  await see(/Next: you, update the stack · S4 #14738 is behind S3 #14737/, next)
})
await scene('Update the stack rebases S4 and what is above it, in order', async () => {
  await next.getByRole('button', { name: 'Update the stack…' }).click()
  const plan = dialog.getByRole('list', { name: 'Plan' })
  await see(/S4 #14738 onto S3 #14737/, plan.locator('li').nth(0))
  await see(/S5 #14739 onto S4 #14738/, plan.locator('li').nth(1))
  await see('Starts 2 CI runs.', dialog)
  await dialog.getByRole('button', { name: 'Update 2 PRs' }).click()
  await see(/Updating the stack in the session of #14737/, dialog)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await dialog.waitFor({ state: 'hidden' })
  changeWorld((world) => void world.prs.filter((pr) => pr.number === 14738).forEach((pr) => Object.assign(pr, { behindParent: false, sha: 'b'.repeat(40), updatedAt: new Date().toISOString() })))
})
await scene('It runs in the background; Activity shows it with its machine', async () => {
  await go('/?at=activity')
  const run = page.locator('.sf-row', { hasText: /Updat(e|ing) the stack|Restack/i }).first()
  await run.waitFor()
  await see(/dev-vm/, run)
})
await scene('Done: the timeline says so, and Next goes back to S3', async () => {
  await go('/?at=activity&view=history&history=feature:ANCR-5737')
  await timeline.getByText('Stack updated · #14738, #14739 rebased and pushed').waitFor({ timeout: 30_000 })
  await go('/?item=feature:ANCR-5737')
  await row(14738).getByText('Behind', { exact: true }).waitFor({ state: 'hidden', timeout: 20_000 })
  await see(/Next: you, finish the review of S3 #14737/, next)
})
await scene('On #14737 every step is viewed: approving and merging is one split button', async () => {
  await next.getByRole('link').first().click()
  await page.waitForURL(/pr=/)
  const viewed = page.getByRole('region', { name: 'State of this PR' }).getByRole('button', { name: /next step$/i })
  await viewed.waitFor({ timeout: 20_000 })
  for (let tries = 0; tries < 15 && (await viewed.isVisible()); tries += 1) {
    await viewed.click()
    await page.waitForTimeout(250)
  }
  await page.getByRole('button', { name: 'Approve and merge when ready' }).first().waitFor()
})
await scene('The arrow holds Approve only', async () => {
  await page.getByRole('button', { name: 'Other ways to approve' }).click()
  await see('Approve only')
  await page.keyboard.press('Escape')
})
await scene('You press Approve and merge when ready', async () => {
  await page.getByRole('button', { name: 'Approve and merge when ready' }).first().click()
  await until('#14737 is in the queue', async () => (await api('/merge-queue')).entries.some((entry) => entry.number === 14737 && entry.state === 'queued'))
})
await scene('The bar says Merging; Stop merging takes it out again', async () => {
  await see('Merging')
  await page.getByRole('button', { name: 'Stop merging' }).first().waitFor()
})
await scene('The queue merges #14736, then #14737', async () => {
  changeWorld((world) => world.prs.filter((pr) => pr.number === 14736 || pr.number === 14737).forEach((pr) => Object.assign(pr, { checks: 'SUCCESS', mergeState: 'CLEAN', mergeable: 'MERGEABLE', draft: false, updatedAt: new Date().toISOString() })))
  const merged = async (number) => (await api('/merge-queue')).entries.some((entry) => entry.number === number && entry.state === 'merged')
  for (const number of [14736, 14737]) {
    await until(`#${number} merges`, async () => {
      await tick('merge-queue')
      return merged(number)
    })
  }
})
await scene('Back on the item: Ship is empty, Verify has both, and the timeline tells each merge', async () => {
  await api('/hub?fresh=1')
  await go('/?item=feature:ANCR-5737')
  await track('Verify').getByText('2').waitFor()
  if (/\d/.test(await track('Ship').innerText())) throw new Error('Ship still counts a PR')
  await stack.getByRole('button', { name: /^\d+ merged.*: show every PR$/ }).click()
  await see(/checked on demo/, row(14734))
  await go('/?at=activity&view=history&history=feature:ANCR-5737')
  for (const number of [14736, 14737]) await timeline.getByText(new RegExp(`#${number}.*merged|Merged #${number}`)).first().waitFor()
})
await finish()
