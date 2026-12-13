import { answers, json } from '../answers.mjs'
import { startFlow } from './scene.mjs'

answers([
  { match: 'Create one Linear bug ticket', text: json('Created.', { id: 'ANCR-9150', url: 'https://linear.app/sandbox/issue/ANCR-9150', existed: false }) },
  { match: 'Post these questions for product', text: json('Posted.', { sent: [{ question: 'Should a partly paid invoice be returnable?', link: 'https://sandbox.slack.com/archives/C1/p1700000000000900' }] }) },
  { match: 'Dev test project', delayMs: 2000, text: json('Tested.', { branch: 'devtest/ANCR-5737', runUrl: '', video: '', passed: 9, failed: 3, cases: [{ id: 'TC-1', title: 'Return a paid invoice', passed: true, note: '' }], bugs: [{ title: 'Return keeps the late fee', summary: 'The credit note shows a fee.', area: 'backend', sure: true }, { title: 'Return email arrives twice', summary: 'Seen once.', area: 'backend', sure: false }], questions: ['Should a partly paid invoice be returnable?'], setup: '' }) },
])
const { page, scene, see, go, finish } = await startFlow('devtest')
const report = page.getByRole('region', { name: 'Dev test report' })

await scene('Item ⋯ holds Run…', async () => {
  await go('/?item=feature:ANCR-5737')
  await page.getByRole('button', { name: 'More for this item' }).click()
  await page.getByRole('button', { name: 'Run…' }).click()
  await see('Dev test the feature')
})
await scene('The report lands in the item, with a score', async () => {
  await page.getByRole('dialog').getByRole('button', { name: 'Run', exact: true }).first().click()
  await report.getByText('9 / 12').waitFor({ timeout: 30_000 })
})
await scene('Each bug says where and how sure; a wrong one is one click', async () => {
  await see('backend · confident', report)
  await report.locator('li', { hasText: 'Return email arrives twice' }).getByRole('button', { name: 'Not a bug' }).click()
  await report.getByRole('button', { name: 'Create 1 ticket…' }).waitFor()
})
await scene('Tickets are created after one confirm', async () => {
  await report.getByRole('button', { name: 'Create 1 ticket…' }).click()
  await page.getByRole('button', { name: 'Yes, create it' }).click()
  await report.getByText('Ticket ANCR-9150').waitFor({ timeout: 30_000 })
})
await scene('Questions are shown first, and posted when you confirm', async () => {
  await report.getByRole('button', { name: 'Post questions to Slack…' }).click()
  await see(/Posted as you in #returns/)
  await page.getByRole('button', { name: 'Post', exact: true }).click()
  await report.getByText('Posted', { exact: true }).waitFor({ timeout: 30_000 })
})
await finish()
