// A feature whose PRs are all merged can skip the check of the whole feature on demo: one confirm, then Close, with Verify shown as skipped.
import { changeData, changeWorld } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const { page, scene, see, go, api, finish } = await startFlow('skip-demo-check')
const next = page.locator('.sf-next')
const dialog = page.getByRole('dialog')
const verify = page.locator('.sf-track li', { hasText: 'Verify' })

changeWorld((world) => {
  for (const pr of world.prs) if (pr.state === 'OPEN' && (pr.number === 14790 || (pr.number >= 14736 && pr.number <= 14741))) Object.assign(pr, { state: 'MERGED', mergedAt: new Date(Date.now() - 3_600_000).toISOString(), updatedAt: new Date().toISOString() })
  for (const ticket of world.tickets) if (ticket.id === 'ANCR-9112' || ticket.id === 'ANCR-5790' || (ticket.parent === 'ANCR-5737' && ticket.labels?.includes('Bug'))) ticket.state = 'Done'
  // The project is yours, so nothing waits on a teammate once the check is out of the way.
  for (const ticket of world.tickets) if (ticket.id === 'ANCR-5737') ticket.assignee = world.viewer
})
changeData('jobs.json', (data) => void (data.jobs = data.jobs.filter((job) => job.kind !== 'devtest')))
await api('/hub?fresh=1')

await scene('All PRs merged: the Next card offers Skip the demo check next to Run…', async () => {
  await go('/?item=feature:ANCR-5737')
  await see('Next: you, test the whole feature on demo', next)
  await next.getByRole('button', { name: 'Run…' }).waitFor()
  await next.getByRole('button', { name: 'Skip the test on demo' }).click()
})
await scene('It asks once, with an optional reason', async () => {
  await see('Verify is marked skipped, not passed', dialog)
  await dialog.getByRole('textbox').fill('Backend refactor, no behavior change')
  await dialog.getByRole('button', { name: 'Skip the test on demo' }).click()
  await dialog.waitFor({ state: 'hidden' })
})
await scene('The feature is at Close, and Verify reads as skipped, not passed', async () => {
  await see('Next: you, close it', next)
  await see('Verify skipped: Backend refactor, no behavior change', next)
  await verify.and(page.locator('.skipped')).waitFor()
  const title = await verify.getAttribute('title')
  if (title !== 'Verify skipped: Backend refactor, no behavior change') throw new Error(`the Verify tooltip says ${title}`)
  if ((await page.locator('.sf-track li.passed', { hasText: 'Verify' }).count()) !== 0) throw new Error('Verify shows as passed')
})
await scene('The history keeps the skip and why', async () => {
  await go('/?at=activity&view=history&history=feature:ANCR-5737')
  await see('Skipped the test of the whole feature on demo: Backend refactor, no behavior change', page.getByRole('list', { name: 'Timeline' }))
})
await finish()
