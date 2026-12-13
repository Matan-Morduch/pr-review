import { answers, json } from '../answers.mjs'
import { startFlow } from './scene.mjs'

const report = { status: 'done', summary: 'Three rules fixed, 71 fewer violations.', waitingFor: '', tested: 'the billing tests', logs: '', prUrl: 'https://github.com/anchor-g/mono/pull/14700', ticket: null }
answers([
  { match: 'Go on with the task from here', text: json('[step:s3] ran\n[step:s4] opened', report) },
  { match: 'Step: do the task|approved (the|this) plan', text: json('[step:s1] 212 in 9 rules\n[step:s2] fixed', { ...report, status: 'waiting', summary: '', waitingFor: 'Run the e2e tests', prUrl: null, runAsYou: { cwd: '/tmp', command: 'echo green', why: 'Needs your demo login' } }) },
  { match: 'asksFirst', text: json('Planned.', { plan: ['Count the violations', 'Fix the safe rules', 'Run the billing e2e tests', 'Open a draft PR'].map((title, at) => ({ title, detail: '', asksFirst: at === 2 })), found: {}, questions: [] }) },
])
const { page, scene, see, go, finish } = await startFlow('task')
const next = page.locator('.sf-next')

await scene('Claude writes a plan, with the steps that ask you first', async () => {
  await go('/?item=work:w-aaaa00007a5c')
  await next.getByRole('button', { name: 'Plan it' }).click()
  await next.getByText('approve the plan').waitFor({ timeout: 20_000 })
  await see('4 steps · 1 asks you first', next)
})
await scene('You can ask for another plan, or approve it', async () => {
  await page.getByLabel('Changes to the plan').waitFor()
  await next.getByRole('button', { name: 'Approve and start' }).click()
})
await scene('Step 3 stops and asks, with the exact command', async () => {
  await next.getByText('step 3 needs your yes').waitFor({ timeout: 20_000 })
  await see('echo green')
})
await scene('Run it for me, then the report and the PR', async () => {
  await page.getByRole('button', { name: /Run it for me/ }).click()
  await next.getByRole('link', { name: 'Review #14700' }).waitFor({ timeout: 30_000 })
  await see('Three rules fixed, 71 fewer violations.')
})
await finish()
