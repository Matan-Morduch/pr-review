// Check the whole feature on demo: Off, chosen before Verify. Once every PR is merged the feature goes to Close by itself, and the history says why.
import { changeData, changeWorld } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const { page, scene, see, go, api, finish } = await startFlow('demo-check-off')
const next = page.locator('.sf-next')
const dialog = page.getByRole('dialog')
const verify = page.locator('.sf-track li', { hasText: 'Verify' })

changeData('jobs.json', (data) => void (data.jobs = data.jobs.filter((job) => job.kind !== 'devtest')))

await scene('The ⋯ menu of a feature has the setting, On by default', async () => {
  await go('/?item=feature:ANCR-5737')
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name: 'Test the whole feature on demo: On…' }).click()
  await see('When all PRs are merged, Verify is skipped', dialog)
})
await scene('Off, with a reason', async () => {
  await dialog.getByRole('radio', { name: /Off/ }).check()
  await dialog.getByRole('textbox').fill('Backend refactor, no behavior change')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name: 'Test the whole feature on demo: Off…' }).waitFor()
  await page.keyboard.press('Escape')
})
await scene('Every PR merges: no check is asked for, the feature is at Close and Verify reads as skipped', async () => {
  changeWorld((world) => {
    for (const pr of world.prs) if (pr.state === 'OPEN' && (pr.number === 14790 || (pr.number >= 14736 && pr.number <= 14741))) Object.assign(pr, { state: 'MERGED', mergedAt: new Date(Date.now() - 3_600_000).toISOString(), updatedAt: new Date().toISOString() })
    for (const ticket of world.tickets) if (ticket.id === 'ANCR-9112' || ticket.id === 'ANCR-5790' || (ticket.parent === 'ANCR-5737' && ticket.labels?.includes('Bug'))) ticket.state = 'Done'
  // The project is yours, so nothing waits on a teammate once the check is out of the way.
  for (const ticket of world.tickets) if (ticket.id === 'ANCR-5737') ticket.assignee = world.viewer
  })
  await api('/hub?fresh=1')
  await go('/?item=feature:ANCR-5737')
  await see('Next: you, close it', next)
  await see('Verify skipped: the test on demo is Off · Backend refactor, no behavior change', next)
  await verify.and(page.locator('.skipped')).waitFor()
  if ((await next.getByText('check the whole feature').count()) !== 0) throw new Error('it still asks for the check')
})
await scene('The history says the setting and why Verify was skipped', async () => {
  await go('/?at=activity&view=history&history=feature:ANCR-5737')
  const timeline = page.getByRole('list', { name: 'Timeline' })
  await see('Test the whole feature on demo: Off · Backend refactor, no behavior change', timeline)
  await see('Verify skipped: the test on demo is Off', timeline)
})
await finish()
