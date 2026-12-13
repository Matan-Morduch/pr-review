import { answers, json } from '../answers.mjs'
import { startFlow } from './scene.mjs'

const option = (key, label) => ({ key, label, detail: '' })
const slices = [
  { id: 'S1', title: 'Waiver model and migration', lane: 'go', dependsOn: [], tasks: 3, summary: '' },
  { id: 'S2', title: 'Waive API', lane: 'go', dependsOn: ['S1'], tasks: 3, summary: '' },
  { id: 'S3', title: 'Bulk waive job', lane: 'go', dependsOn: ['S1'], tasks: 3, summary: '' },
]
answers([
  { match: 'Step: (read|understand)', delayMs: 2500, text: json('Read the ticket.', { understand: { summary: 'A vendor can resend every overdue invoice at once.', parts: [], edgeCases: [], unclear: [] } }) },
  { match: 'Matan.s own answer, word for word', text: json('Wrote the answers into the spec.', { questions: [] }) },
  { match: 'failing audit raises', text: json('The plan is written.', { audits: [{ name: 'S3 resends every invoice in one transaction', status: 'needs-you', note: 'It would lock the table for seconds.' }], decisions: [] }) },
  { match: '"dependsOn": \\[\\]', text: json('Three slices.', { audits: [], slices }) },
  { match: '"specDir"', text: json('The spec is written.', { specDir: 'specs/9301', questions: [
    { id: 'q1', question: 'Who can resend?', why: 'The ticket does not say.', options: [option('1', 'Admins only'), option('2', 'Any seller')], recommended: '1', evidence: '', board: null },
    { id: 'q2', question: 'Resend in bulk from the list?', why: '', options: [option('1', 'Yes, up to 100'), option('2', 'One at a time')], recommended: '1', evidence: '', board: null },
  ] }) },
  { match: 'Step: build', text: json('S1 starts.\n[session] {"machine": "dev-vm", "name": "ancr-9301-s1", "branch": "waive-s1", "base": "master", "prompt": "Build S1"}', { started: ['S1'] }) },
])

const { page, scene, see, go, api, finish } = await startFlow('feature')
const next = page.locator('.sf-next')

await scene('New… asks what kind of work, and the ticket waits there', async () => {
  await go('/?at=work')
  await page.getByRole('button', { name: 'New…' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('li', { hasText: 'ANCR-9301' }).getByRole('button', { name: 'Use' }).click()
})
await scene('Start makes one item page, and Understand runs by itself', async () => {
  await page.getByRole('dialog').getByRole('button', { name: /^Start/ }).first().click()
  await page.waitForURL(/item=/)
  await see('Next by itself: understand it', next)
})
await scene('Open points become decision cards with a recommended answer', async () => {
  await next.getByText('answer 2 decision cards').waitFor({ timeout: 30_000 })
  await see('Who can resend?')
  await see('Recommended')
})
await scene('The recommended answer on one, your own on the other', async () => {
  await page.getByRole('radio', { name: /Admins only/ }).click()
  await see('1 answered · 1 open', next)
  const card = page.locator('[data-card="q2"]')
  await card.getByRole('radio', { name: /My own answer/ }).click()
  await card.getByLabel('Your own answer').fill('Yes, but only from the Overdue filter')
  await page.reload()
  await page.waitForFunction(() => document.querySelector('[data-card="q2"] textarea')?.value.includes('Overdue'))
  await card.getByRole('button', { name: 'Use this answer' }).click()
})
await scene('Write answers sends them, and Claude plans by itself', async () => {
  await next.getByRole('button', { name: 'Write answers (2)' }).click()
  await next.getByText('settle 1 audit').waitFor({ timeout: 40_000 })
  await see('3 slices')
})
await scene('An open audit blocks the build; its answer opens it', async () => {
  if (await page.getByRole('button', { name: 'Build 3 slices' }).count()) throw new Error('Build is offered while an audit is open')
  await page.getByLabel(/Your answer to S3/).fill('Batch by 20, one transaction each')
  await page.getByRole('button', { name: 'Answer', exact: true }).last().click()
  await next.getByRole('button', { name: 'Build 3 slices' }).waitFor()
  await see(/already wait/, next)
})
await scene('One Build button, no mode and no cap', async () => {
  await next.getByRole('button', { name: 'Build 3 slices' }).click()
  await see(/Next by itself: build/, next)
  const { item } = await api(`/item?id=${new URL(page.url()).searchParams.get('item')}`)
  if (item.stage !== 'build') throw new Error(`stage is ${item.stage}`)
})
await finish()
