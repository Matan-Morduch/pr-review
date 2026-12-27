import { startFlow } from './scene.mjs'

const { page, scene, see, gone, go, goWork, api, tick, finish } = await startFlow('autopilot')
const table = page.getByRole('region', { name: 'Autopilot of ANCR-5737' })
const row = (name) => page.getByRole('group', { name, exact: true })
const pressed = async (name, level) => {
  const found = await row(name).getByRole('button', { name: level, exact: true }).getAttribute('aria-pressed')
  if (found !== 'true') throw new Error(`"${name}" is not set to ${level}`)
}
const until = async (what, check) => {
  for (let tries = 0; tries < 60; tries += 1) {
    if (await check()) return
    await page.waitForTimeout(250)
  }
  throw new Error(`Did not happen: ${what}`)
}
const jobs = async (kind) => (await api('/jobs?ticket=ANCR-5737')).jobs.filter((job) => job.kind === kind)

await tick('jobs')
await until('the investigation is done', async () => (await jobs('investigate')).some((job) => job.state === 'done'))
await tick('jobs')

await scene('The page of a project says its level', async () => {
  await go('/?item=feature:ANCR-5737')
  await page.getByRole('button', { name: 'Autopilot of ANCR-5737: Recommended' }).waitFor()
})

await scene('The levels, and Custom with the full list', async () => {
  await page.getByRole('button', { name: /^Autopilot of ANCR-5737:/ }).click()
  if (!(await table.getByRole('radio', { name: /^Recommended/ }).isChecked())) throw new Error('Recommended is not chosen')
  await table.getByRole('radio', { name: /^Custom/ }).check()
  await see(/5 by itself, 8 ask/, table)
})

await scene('Reading runs by itself', async () => {
  await pressed('Look into new bugs', 'By itself')
  await pressed('Check my fixes on demo', 'By itself')
  await pressed('Test frontend PRs on their preview', 'By itself')
})

await scene('Writing asks, merging never', async () => {
  await pressed('Fix bugs it is sure about', 'Ask me')
  await pressed('Test the finished feature on demo', 'Ask me')
  await see('It never merges without your approval.', table)
  if (await row('Merge').count()) throw new Error('Merge is in the list')
  await see('24 of 24 accepted, none reopened or reverted', table)
})

await scene('Promote draft fix PRs; a preview says what that starts', async () => {
  await row('Fix bugs it is sure about').getByRole('button', { name: 'By itself' }).click()
  await see('This starts 1 fix now.', table)
  await page.reload()
  await page.getByRole('button', { name: /^Autopilot of ANCR-5737:/ }).click()
  await see('This starts 1 fix now.', table)
})

await scene('Save does exactly that', async () => {
  await table.getByRole('button', { name: 'Save', exact: true }).click()
  await see(/6 by itself, 7 ask/, table)
  await until('the fix PR', async () => (await jobs('fix')).some((job) => job.state === 'done' && job.by === 'app'))
})

await scene('When messages may go out, for all projects', async () => {
  await go('/?at=settings')
  await see(/Sun to Thu. Claude keeps working at night/)
  await page.getByRole('button', { name: 'Change when messages may go out' }).click()
  await page.getByRole('button', { name: 'Thu', exact: true }).click()
  await page.getByRole('dialog', { name: 'When may messages go out?' }).getByRole('button', { name: 'Save' }).click()
  await see(/Sun to Wed. Claude keeps working at night/)
})

await scene('Whose bugs go to QA stands under the action that moves the tickets', async () => {
  await go('/?item=feature:ANCR-5737')
  await page.getByRole('button', { name: /^Autopilot of ANCR-5737:/ }).click()
  await table.getByRole('button', { name: 'Change whose bugs go to Ready for QA' }).click()
  const people = page.getByRole('dialog', { name: 'Whose bugs go to Ready for QA?' })
  const box = people.getByLabel('Find a Linear user')
  await box.fill('a')
  const first = people.getByRole('button', { name: /^\+ / }).first()
  const name = (await first.innerText()).slice(2)
  await first.click()
  await people.getByRole('button', { name: `Remove ${name}` }).waitFor()
  await people.getByRole('button', { name: 'Done' }).click()
  await see(new RegExp(`Bugs opened by .*${name}.* go to Ready for QA. Others go to Done.`), table)
})

await scene('Ask me arrives in the Inbox as one click, batched: Create 3 tickets', async () => {
  await goWork()
  await page.getByRole('button', { name: 'Create 3 tickets', exact: true }).waitFor()
})

await scene('The click makes three tickets, and the row goes', async () => {
  await page.getByRole('button', { name: 'Create 3 tickets', exact: true }).click()
  await until('three tickets', async () => (await jobs('ticket')).filter((job) => job.state === 'done').length === 3)
  await page.getByRole('button', { name: 'Create 3 tickets', exact: true }).waitFor({ state: 'hidden' })
})

await scene('Pause all: nothing new starts', async () => {
  await page.getByRole('button', { name: 'Pause all' }).first().click()
  await see(/Autopilot paused/)
  const before = (await api('/jobs?ticket=ANCR-5737')).jobs.length
  await tick('automation')
  await tick('jobs')
  if ((await api('/jobs?ticket=ANCR-5737')).jobs.length !== before) throw new Error('Something started while paused')
})

await scene('Settings says it is paused, and Continue in the sidebar turns it back on', async () => {
  await go('/?at=settings')
  await see('Autopilot paused.')
  if (await page.getByRole('main').getByRole('button', { name: /^(Pause all|Continue)$/ }).count()) throw new Error('Pause all belongs in the sidebar only')
  await page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: 'Pause all' }).waitFor()
  await page.getByText('Autopilot paused.').waitFor({ state: 'detached' })
})

await finish()
