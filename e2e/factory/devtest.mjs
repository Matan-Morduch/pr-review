// Flow "Dev test a feature on demo": one scene here for each scene of the flow player.
import { answers, changeData, changeWorld, json } from '../answers.mjs'
import { startFlow } from './scene.mjs'
import { openItemMenu } from '../itemMenu.mjs'

const THREADS = ['https://sandbox.slack.com/archives/C1/p1700000000000901', 'https://sandbox.slack.com/archives/C1/p1700000000000902']
const QUESTIONS = ['Can a partly paid invoice be returned?', 'Should the client get the return email too?']
const bug = (title, area, sure, actual) => ({ title, summary: actual, area, sure, actual })
const reply = (text) => ({ who: 'Noa Product', at: new Date(Date.now() + 60_000).toISOString(), text, label: 'other' })
answers([
  { match: 'Create one Linear bug ticket.*late fee', text: json('Created.', { id: 'ANCR-9150', url: 'https://linear.app/sandbox/issue/ANCR-9150', existed: false }) },
  { match: 'Create one Linear bug ticket.*draft invoices', text: json('Created.', { id: 'ANCR-9151', url: 'https://linear.app/sandbox/issue/ANCR-9151', existed: false }) },
  { match: 'Post these questions for product', text: json('Posted.', { sent: QUESTIONS.map((question, at) => ({ question, link: THREADS[at] })) }) },
  { match: 'read each thread below', text: json('Read.', { threads: [{ thread: THREADS[0], replies: [reply('No. Refund the paid part first, then return the rest.')] }, { thread: THREADS[1], replies: [reply('Yes, same template, without the internal note.')] }] }) },
  { match: 'Product answered these questions', text: 'Both answers are in the plan now.' },
  { match: 'Dev test project', delayMs: 4000, text: json('Tested.', { branch: 'devtest/ANCR-5737', runUrl: '', video: 'run.webm', passed: 9, failed: 3, cases: [{ id: 'TC-1', title: 'Return a paid invoice', passed: true, note: '' }, { id: 'TC-7', title: 'Return with a late fee', passed: false, note: 'The credit note shows a fee' }], bugs: [bug('Return keeps the late fee on the credit note', 'backend', true, 'The credit note shows a $10.01 fee'), bug('Return button shows on draft invoices', 'frontend', true, 'Seen in both runs'), bug('Return email arrives twice', 'backend', false, 'Seen once in 2 runs')], questions: QUESTIONS, setup: '' }) },
])
const { page, scene, see, go, goWork, api, tick, finish } = await startFlow('devtest')
const next = page.locator('.sf-next')
const dialog = page.getByRole('dialog')
const report = page.getByRole('region', { name: 'Report of the test on demo' })
const waiting = page.getByRole('region', { name: 'Waiting on you' })
const timeline = page.getByRole('list', { name: 'Timeline' })

// The flow starts when all 7 PRs are merged, and the bug of another flow is out of the way.
changeWorld((world) => {
  for (const pr of world.prs) if (pr.state === 'OPEN' && (pr.number === 14790 || (pr.number >= 14736 && pr.number <= 14741))) Object.assign(pr, { state: 'MERGED', mergedAt: new Date(Date.now() - 3_600_000).toISOString() })
  for (const ticket of world.tickets) if (ticket.id === 'ANCR-9112' || (ticket.parent === 'ANCR-5737' && ticket.labels?.includes('Bug'))) ticket.state = 'Done'
})
changeData('jobs.json', (data) => void (data.jobs = data.jobs.filter((job) => job.kind !== 'devtest')))
await api('/hub?fresh=1')

await scene('All PRs are on demo: the Next line offers Run…, and so does ⋯', async () => {
  await go('/?item=feature:ANCR-5737')
  await page.locator('.sf-track li[aria-current]').getByText('Verify').waitFor()
  await page.getByRole('button', { name: '7 merged: show every PR' }).click()
  await see('merged · checked on demo', page.locator('[data-row$="#14734"]'))
  await see('Next: you, test the whole feature on demo', next)
  await next.getByRole('button', { name: 'Run…' }).waitFor()
  const { more } = await openItemMenu(page)
  await more.click()
  for (const name of ['Wait for an answer…', 'Hold…', 'Start a new conversation', 'Close…', 'Archive']) await page.getByRole('button', { name, exact: true }).waitFor()
  await page.getByRole('button', { name: 'Run…' }).first().click()
})
await scene('Run… lists the jobs you start by hand', async () => {
  for (const job of ['Test the feature on demo', 'What is still open', 'Check production']) await see(job, dialog)
  await dialog.locator('li', { hasText: 'Test the feature on demo' }).getByRole('button', { name: 'Run' }).click()
})
await scene('It runs on demo, and Activity shows it', async () => {
  await see(/Next by itself: test the whole feature on demo/, next)
  await page.getByLabel('Places').getByRole('link', { name: /^Activity/ }).click()
  await page.locator('[data-row], .sf-row', { hasText: /Test on demo/ }).filter({ hasText: 'ANCR-5737' }).first().waitFor()
  await go('/?item=feature:ANCR-5737')
})
await scene('The report lands in the item: one line with the score, and Watch the run', async () => {
  await report.getByText(/Test on demo 9\/12 passed/).waitFor({ timeout: 40_000 })
  await report.getByRole('link', { name: 'Watch the run' }).waitFor()
  await report.getByRole('button', { name: 'Details' }).click()
  await see('Test cases (2 of 12 listed)', dialog)
  await dialog.getByRole('button', { name: 'Done' }).click()
})
await scene('Each bug waits on you with its own page, which says where and how sure; a wrong one is one click', async () => {
  for (const title of ['late fee on the credit note', 'draft invoices', 'Return email arrives twice']) await waiting.locator('li', { hasText: title }).getByText('Bug', { exact: true }).waitFor()
  await waiting.locator('li', { hasText: 'Return email arrives twice' }).getByRole('link').click()
  await page.waitForURL(/item=/)
  const found = page.getByRole('region', { name: 'What the test on demo found' })
  await see('backend', found)
  await see('Claude is not sure', found)
  await page.getByRole('button', { name: 'Not a bug' }).first().click()
  await dialog.getByRole('button', { name: 'Not a bug' }).click()
  await go('/?item=feature:ANCR-5737')
  await waiting.locator('li', { hasText: 'late fee on the credit note' }).waitFor()
  await waiting.locator('li', { hasText: 'Return email arrives twice' }).waitFor({ state: 'hidden' })
})
await scene('One click and one confirm create the tickets', async () => {
  await report.getByRole('button', { name: 'Create 2 tickets…' }).click()
  await page.getByRole('button', { name: 'Yes, create them' }).click()
  for (const ticket of ['ANCR-9150', 'ANCR-9151']) await waiting.getByText(ticket).first().waitFor({ timeout: 40_000 })
})
await scene('Questions for product wait on you too, and are posted when you confirm', async () => {
  for (const question of QUESTIONS) await see(question, waiting)
  await waiting.getByRole('button', { name: 'Ask product all 2…' }).click()
  for (const question of QUESTIONS) await see(question, dialog)
  await see(/Posted as you in #returns/, dialog)
  await dialog.getByRole('button', { name: 'Post', exact: true }).click()
  for (const question of QUESTIONS) await see('Asked in Slack', waiting.locator('li', { hasText: question }))
})
await scene('The posted questions become a Wait by themselves', async () => {
  await see(/Waiting: Product answers 2 questions/, next)
  await next.getByRole('link', { name: 'Open the thread' }).waitFor()
  await go('/?at=activity&view=history&history=feature:ANCR-5737')
  await see('Waiting: Product answers 2 questions', timeline)
  await go('/?item=feature:ANCR-5737')
})
await scene('A reply arrives: it is blocked on you in the Inbox', async () => {
  await tick('waits')
  await goWork()
  const row = page.locator('[data-row]', { hasText: 'Noa Product replied' })
  await row.waitFor({ timeout: 30_000 })
  await row.getByRole('link', { name: 'Open' }).click()
  await page.waitForURL(/item=feature/)
})
await scene('The answers show in the item, and one click adds them to the plan', async () => {
  const card = page.getByRole('region', { name: 'The answer' })
  await see('Product replied', card)
  for (const text of [...QUESTIONS, /Refund the paid part first/, /Yes, same template/]) await see(text, card)
  await card.getByRole('button', { name: 'Add to the plan' }).click()
  await page.getByLabel('Conversation').getByText('Both answers are in the plan now.').waitFor({ timeout: 30_000 })
  await card.waitFor({ state: 'hidden' })
})
await finish()
