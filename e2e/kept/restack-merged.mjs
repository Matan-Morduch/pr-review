// A parent squash-merged under a stack: the child still holds its commits, so the app says so and restacks it onto master from the parent's last head.
import { answers, changeData, changeWorld, json, outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

answers([{ match: '^Restack these stacked PR branches', delayMs: 1500, text: json('Done.', { results: [14167, 14168, 14169, 14170].map((pr) => ({ pr, status: 'restacked', note: '' })) }) }])
changeData('merge-queue.json', (queue) => void (queue.entries = queue.entries.filter((entry) => entry.number !== 14166)))
const { page, scene, see, go, api, finish } = await startFlow('kept-restack-merged')
const next = page.locator('.sf-next')
const dialog = page.getByRole('dialog')
const until = async (what, check) => {
  for (let tries = 0; tries < 80; tries += 1) {
    if (await check()) return
    await page.waitForTimeout(250)
  }
  throw new Error(`Did not happen: ${what}`)
}
const headOf = async (number) => (await api('/hub?fresh=1')).projects.flatMap((project) => project.prs).find((pr) => pr.number === number).headSha
const squash = (parent, head, child) =>
  changeWorld((world) => {
    for (const pr of world.prs) {
      if (pr.number === parent) Object.assign(pr, { state: 'MERGED', mergedAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
      if (pr.number === child) Object.assign(pr, { base: 'master', movedOffRef: head })
    }
  })
const restackPrompts = () => outward().filter((entry) => entry.to === 'claude' && /^Restack these stacked PR branches/.test(entry.prompt ?? ''))

const s1Head = await headOf(14166)
squash(14166, 'pay-1', 14167)
await api('/hub?fresh=1')

await scene('S1 squash-merged: Next asks to restack its child on master and says the diff repeats S1', async () => {
  await go('/?item=feature:ANCR-8725')
  await see(/Next: you, restack .*#14167 on master \(.*#14166 merged\)/, next)
  await see(/still contains .*'s commits; restack to see only .*'s changes/, next)
})
await scene('The PR page says the same before the review, with Restack on master', async () => {
  await go(`/?pr=${encodeURIComponent('anchor-g/mono#14167')}`)
  const bar = page.getByRole('region', { name: 'State of this PR' })
  await see(/Still holds the commits of .*#14166/, bar)
  await see(/restack to see only .*'s changes/, bar)
  await bar.getByRole('button', { name: 'Restack on master' }).waitFor()
})
await scene('No PR of the stack has a session: Restack opens one on the child and rebases --onto master from S1\'s last head', async () => {
  await go('/?item=feature:ANCR-8725')
  await next.getByRole('button', { name: 'Restack…' }).click()
  await see(/the app opens one for #14167/, dialog)
  await dialog.getByRole('button', { name: /^Update \d PRs?$/ }).click()
  await see(/Updating the stack in the session of #14167|Done\./, dialog)
  await until('the restack reached Claude', async () => restackPrompts().length > 0)
  const { prompt } = restackPrompts()[0]
  if (!prompt.includes(`git rebase --onto origin/master ${s1Head} pay-2`)) throw new Error(`The restack does not drop S1's commits:\n${prompt.slice(0, 600)}`)
  if (!prompt.includes('git fetch origin pull/14166/head')) throw new Error('The restack does not fetch S1\'s last head')
  await see(/Done\. #14167 rebased and pushed/, dialog)
})
await scene('Restacked: Next no longer asks for it', async () => {
  changeWorld((world) => void world.prs.filter((pr) => pr.number === 14167).forEach((pr) => Object.assign(pr, { restacked: true, sha: 'c'.repeat(40), updatedAt: new Date().toISOString() })))
  await api('/hub?fresh=1')
  await go('/?item=feature:ANCR-8725')
  await next.waitFor()
  await until('Next moved on', async () => !/restack/.test(await next.innerText()))
})
await scene('With Autopilot set to restack by itself, the next squash-merge is restacked without a click', async () => {
  const s2Head = await headOf(14167)
  squash(14167, 'pay-2', 14168)
  await api('/hub?fresh=1')
  const before = restackPrompts().length
  await api('/autopilot', { project: 'ANCR-8725', on: true, levels: { restack: 'self' } }, 'PUT')
  await until('Autopilot started the restack', async () => restackPrompts().length > before)
  const { prompt } = restackPrompts().at(-1)
  if (!prompt.includes(`git rebase --onto origin/master ${s2Head} pay-3`)) throw new Error(`Autopilot's restack does not drop S2's commits:\n${prompt.slice(0, 600)}`)
  await go('/?item=feature:ANCR-8725')
  await see(/Next by itself: restack .*#14168 on master \(.*#14167 merged\)/, next)
})
await finish()
