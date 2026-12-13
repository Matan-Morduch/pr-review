import { startFlow } from './scene.mjs'

const { page, scene, see, gone, go, api, tick, finish } = await startFlow('autopilot')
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

await scene('One switch per feature, and what it lets Autopilot do', async () => {
  await go('/?project=ANCR-5737')
  await table.scrollIntoViewIfNeeded()
  await see('3 by itself, 5 ask', table)
  if ((await table.getByRole('switch').getAttribute('aria-checked')) !== 'true') throw new Error('The switch is off')
})

await scene('Reading runs by itself, writing asks, merging never', async () => {
  await pressed('Investigate new bugs', 'By itself')
  await pressed('Watch rollouts, check fixes on demo', 'By itself')
  await pressed('Open a draft fix PR when confident', 'Ask me')
  if ((await row('Merge').getByRole('button').allInnerTexts()).join() !== 'Never') throw new Error('Merge has another choice than Never')
  await see('24 of 24 accepted, none reopened or reverted', table)
})

await scene('Ask me arrives as one click, batched: Create 3 tickets', async () => {
  await table.getByRole('button', { name: 'Create 3 tickets' }).click()
  await gone('Create 3 tickets', table.getByRole('list', { name: 'Autopilot asks' }))
  await until('three tickets', async () => (await jobs('ticket')).filter((job) => job.state === 'done').length === 3)
})

await scene('Promote draft fix PRs; a preview says what that starts', async () => {
  await row('Open a draft fix PR when confident').getByRole('button', { name: 'By itself' }).click()
  await see('This starts 1 fix now.', table)
  await page.reload()
  await see('This starts 1 fix now.', table)
  await table.scrollIntoViewIfNeeded()
})

await scene('Save does exactly that', async () => {
  await table.getByRole('button', { name: 'Save', exact: true }).click()
  await see('4 by itself, 4 ask', table)
  await until('the fix PR', async () => (await jobs('fix')).some((job) => job.state === 'done' && job.by === 'app'))
})

await scene('Daily limits and work hours, for all projects', async () => {
  await table.getByRole('button', { name: 'Change' }).click()
  await page.getByLabel('Runs per day').fill('80')
})

await scene('The new limit shows in the table', async () => {
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await see('Daily limits · 80 runs, $40', table)
})

await scene('Pause all: nothing new starts', async () => {
  await table.getByRole('button', { name: 'Pause all' }).click()
  await see('Autopilot paused.', table)
  const before = (await api('/jobs?ticket=ANCR-5737')).jobs.length
  await tick('automation')
  await tick('jobs')
  if ((await api('/jobs?ticket=ANCR-5737')).jobs.length !== before) throw new Error('Something started while paused')
})

await scene('Resume turns it back on', async () => {
  await table.getByRole('button', { name: 'Resume' }).click()
  await gone('Autopilot paused.', table)
})

await scene('Reaching the cap pauses it and puts one item in the Inbox', async () => {
  await api('/autopilot', { limits: { runsPerDay: 1 } }, 'PUT')
  const { blocked } = await api('/inbox')
  if (blocked.filter((entry) => entry.rule === 'budget').length !== 1) throw new Error('The Inbox does not say that the limit was reached')
  await page.reload()
  await see('Daily cap reached · Autopilot paused.', table)
  await table.scrollIntoViewIfNeeded()
})

await finish()
