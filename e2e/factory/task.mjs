// Flow "A task, from a sentence to a PR": one scene here for each scene of the flow player.
import { answers, json, outward } from '../answers.mjs'
import { startFlow } from './scene.mjs'

const report = { status: 'done', summary: 'Done: 3 rules fixed, 71 fewer violations, e2e green. Left: 6 rules need real changes.', waitingFor: '', tested: 'the billing tests', logs: '', prUrl: 'https://github.com/anchor-g/mono/pull/14700', ticket: null }
const steps = ['Count the violations per rule in billing/', 'Fix the 3 safe rules with the autofixer', 'Run the billing e2e tests on demo', 'Open a draft PR']
answers([
  { match: 'Go on with the task from here', text: json('[step:s3] e2e green\n[step:s4] opened', report) },
  { match: 'Matan (approved|answered|said).*Run the e2e tests|go ahead|Go ahead', text: json('It needs your login.', { ...report, status: 'waiting', summary: '', waitingFor: 'Run the e2e tests', prUrl: null, runAsYou: { cwd: '/tmp', command: 'echo yarn test billing --env demo', why: 'This step needs your demo login' } }) },
  { match: 'Step: do the task', delayMs: 1500, text: json('[step:s1] 212 in 9 rules\n[step:s2] one commit per rule', { ...report, status: 'waiting', summary: '', waitingFor: 'Run the e2e tests', prUrl: null }) },
  { match: 'asksFirst', delayMs: 800, text: json('Planned.', { plan: steps.map((title, at) => ({ title, detail: at === 2 ? 'runs as you: needs your demo login' : '', asksFirst: at === 2 })), found: {}, questions: [] }) },
])
const { page, scene, see, go, finish } = await startFlow('task')
const next = page.locator('.sf-next')
const dialog = page.getByRole('dialog')
const plan = page.getByRole('list', { name: 'Plan' })
const step = (at) => plan.locator('li', { hasText: steps[at] })

await scene('New… › Task: one sentence, then Plan first or Start now', async () => {
  await go('/?at=work')
  await page.getByRole('button', { name: 'New…' }).first().click()
  await dialog.getByRole('radio', { name: /Task/ }).click()
  await dialog.getByLabel('What should happen').fill('Burn down the anchorlint baseline in billing/')
  await dialog.getByRole('button', { name: 'Start now' }).waitFor()
  await dialog.getByRole('button', { name: 'Plan first' }).click()
  await page.waitForURL(/item=work/)
})
await scene('Claude writes a plan; steps that touch shared things ask you first', async () => {
  await step(0).waitFor({ timeout: 20_000 })
  await see('Next: you, approve the plan', next)
  await see('4 steps · 1 asks you first', next)
  await see('asks you first', step(2))
  if (await step(0).getByText('asks you first').count()) throw new Error('a safe step asks too')
})
await scene('You can ask for a new plan, or approve and start', async () => {
  await page.getByLabel('Changes to the plan').fill('Keep the commits small')
  await page.getByRole('button', { name: 'Ask for a new plan' }).click()
  await see(/Next by itself: write the plan/, next)
  await next.getByRole('button', { name: 'Approve and start' }).waitFor({ timeout: 20_000 })
  if (!outward().some((entry) => /Keep the commits small/.test(entry.prompt ?? ''))) throw new Error('Claude did not get the change')
  await next.getByRole('button', { name: 'Approve and start' }).click()
})
await scene('Steps run in order; step 3 stops and asks, as the plan said', async () => {
  await next.getByText('step 3 needs your yes').waitFor({ timeout: 20_000 })
  await see('212 in 9 rules', step(0))
  await step(0).getByLabel('done').waitFor()
  await step(2).getByLabel('needs you').waitFor()
  await step(3).getByLabel('waiting').waitFor()
  await next.getByRole('button', { name: 'Yes, go on' }).click()
})
await scene('A command that must run as you: the exact command, and where it runs', async () => {
  const card = page.getByRole('region', { name: 'Run as you' })
  await card.waitFor({ timeout: 20_000 })
  await see('logged in Activity', card)
  await see(/echo yarn test billing --env demo/, card)
  await see(/needs your demo login/, card)
  await card.getByRole('button', { name: 'Copy' }).waitFor()
  await card.getByRole('button', { name: 'Run it for me on dev-vm' }).click()
})
await scene('The report: what is done, what is left, and the PR', async () => {
  await next.getByRole('link', { name: 'Review #14700' }).waitFor({ timeout: 30_000 })
  await see(/71 fewer violations/, next)
  const last = page.getByRole('group', { name: 'Last run' })
  await see(/Last run · .* · Done: 3 rules fixed, 71 fewer violations, e2e green\./, last)
  if (await page.getByRole('region', { name: 'Report' }).count()) throw new Error('a finished report with a PR still takes the main card')
  await last.locator('summary').click()
  await see(/Left: 6 rules/, last)
  await page.locator('.sf-track li[aria-current]').getByText('Review').waitFor()
  await next.getByRole('link', { name: 'Review #14700' }).click()
  await page.waitForURL(/pr=/)
  await see(/Small cleanup of the date helper/)
})
await finish()
