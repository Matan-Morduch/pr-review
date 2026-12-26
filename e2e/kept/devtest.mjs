import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, json, outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const file = path.join(process.env.E2E_SANDBOX, 'data', 'improvements.json')
const improve = (over) => {
  const stored = JSON.parse(readFileSync(file, 'utf8'))
  const items = stored.projects['ANCR-5737'].map((item) => (item.id === 'I-1' ? { ...item, ...over } : item))
  writeFileSync(file, JSON.stringify({ ...stored, projects: { ...stored.projects, 'ANCR-5737': items } }))
}
const passed = { branch: '', runUrl: 'https://github.com/anchor-g/playwright-e2e/actions/runs/1', video: '', passed: 4, failed: 0, cases: [{ id: 'TC-1', title: 'The reason shows', passed: true, note: '' }], bugs: [], questions: [], setup: 'One returned invoice' }
answers([
  { match: 'finds your dev test report hard to read', text: json('Shorter.', { ...passed, failed: 1, bugs: [{ title: 'Returning twice shows nothing at all.', summary: 'A blank page.', area: 'frontend', sure: true, steps: [], today: '', expected: '', actual: 'A blank page', why: '', dev: '', media: [] }] }) },
  { match: 'Create one Linear bug ticket', text: json('Created.', { id: 'ANCR-9150', url: 'https://linear.app/sandbox/issue/ANCR-9150', existed: false }) },
  { match: 'Is it on every page', text: 'Only on the invoice page.' },
  { match: 'Show the return reason on the invoice', text: json('Tested.', passed) },
])
const { page, scene, see, go, finish } = await startFlow('kept-devtest')
const dialog = page.getByRole('dialog')
const request = page.getByRole('region', { name: 'The request' })

const waiting = page.getByRole('region', { name: 'Waiting on you' })
const ANSWERS = { 'Should a partly paid invoice be returnable?': 'No, refund the paid part first.', 'Who gets the return email?': 'The client and the vendor.' }
const card = (question) => waiting.locator('li', { hasText: question })
const box = (question) => waiting.getByLabel(`Your answer to: ${question}`)
const sendBar = page.getByRole('region', { name: 'Your answers' })
const is = (found, wanted, what) => {
  if (found !== wanted) throw new Error(`${what}: expected ${wanted}, found ${found}`)
}

await scene('Answers to two dev test questions are drafts that stay over a reload; no question has its own Send', async () => {
  await go('/?item=feature:ANCR-5737')
  for (const [question, answer] of Object.entries(ANSWERS)) {
    await card(question).getByRole('button', { name: 'Answer…' }).click()
    await box(question).fill(answer)
    is(await card(question).getByRole('button', { name: 'Send', exact: true }).count(), 0, `Send buttons on "${question}"`)
  }
  await sendBar.getByRole('button', { name: 'Send 2 answers' }).waitFor()
  await page.reload()
  for (const [question, answer] of Object.entries(ANSWERS)) is(await box(question).inputValue(), answer, `draft of "${question}" after a reload`)
  await sendBar.getByRole('button', { name: 'Send 2 answers' }).waitFor()
})
await scene('Cancel drops only the draft of its own question', async () => {
  const [first, second] = Object.keys(ANSWERS)
  await card(second).getByRole('button', { name: 'Cancel' }).click()
  await box(second).waitFor({ state: 'hidden' })
  await sendBar.getByRole('button', { name: 'Send 1 answer' }).waitFor()
  is(await box(first).inputValue(), ANSWERS[first], 'the other draft')
  await card(second).getByRole('button', { name: 'Answer…' }).click()
  await box(second).fill(ANSWERS[second])
  await sendBar.getByRole('button', { name: 'Send 2 answers' }).waitFor()
})
await scene('Cmd+Enter sends both answers to the lead in one message, and both questions turn answered', async () => {
  const before = outward().filter((entry) => entry.to === 'claude').length
  await box(Object.keys(ANSWERS)[0]).press('ControlOrMeta+Enter')
  for (const [question, answer] of Object.entries(ANSWERS)) await card(question).getByText(`You: ${answer}`).waitFor({ timeout: 15_000 })
  await sendBar.waitFor({ state: 'hidden' })
  for (let tries = 0; tries < 40 && outward().filter((entry) => entry.to === 'claude').length === before; tries += 1) await page.waitForTimeout(250)
  const sent = outward().filter((entry) => entry.to === 'claude').slice(before).filter((entry) => /I answered 2 questions/.test(entry.prompt))
  is(sent.length, 1, 'messages to the lead with the answers')
  for (const answer of Object.values(ANSWERS)) if (!sent[0].prompt.includes(answer)) throw new Error(`The message to the lead lacks "${answer}"`)
  await page.getByLabel('Conversation').getByText(/I answered 2 questions/).first().waitFor({ timeout: 15_000 })
})
await scene('A bug of the dev test opens with its whole story', async () => {
  await go('/?item=feature:ANCR-5737')
  await page.getByRole('region', { name: 'Waiting on you' }).getByRole('link', { name: 'Second return shows a blank page' }).click()
  const story = page.getByRole('region', { name: 'What the test on demo found' })
  await story.getByText('A message says it is already returned').waitFor()
  await story.getByText('Press Return again').waitFor()
})
await scene('Claude answers a question about it, with the report at hand', async () => {
  await page.getByLabel('Message').fill('Is it on every page?')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await see('Only on the invoice page.')
})
await scene('The ticket takes a note of yours along, and can go to the teammate at once', async () => {
  await page.locator('.sf-next').getByRole('button', { name: 'Create ticket' }).click()
  await dialog.getByLabel(/Anything to add/).fill('Reported by Dana')
  await dialog.getByRole('button', { name: 'Create the ticket and give it to Dana Frontend' }).waitFor()
  await dialog.getByRole('button', { name: 'Create ticket' }).click()
  await page.locator('.sf-item-head').getByText('ANCR-9150').waitFor({ timeout: 30_000 })
  await page.getByRole('region', { name: 'What the test on demo found' }).waitFor()
})
await scene('A request waits for new replies, and comes back when you say so', async () => {
  improve({ link: 'https://sandbox.slack.com/archives/C1/p1700000000000100', status: 'todo', research: 'Show it under the total.', researchedAt: new Date().toISOString() })
  await go('/?item=task:imp:ANCR-5737:I-1')
  await request.getByText('Show it under the total.').waitFor()
  await request.getByRole('button', { name: 'Wait for new replies' }).click()
  await page.locator('.sf-next').getByText(/a reply in the Slack thread/).waitFor()
  await request.getByRole('button', { name: 'Bring it back now' }).click()
  await request.getByRole('button', { name: 'Wait for new replies' }).waitFor()
})
await scene('Its research can be saved as a file', async () => {
  const [saved] = await Promise.all([page.waitForEvent('download'), request.getByRole('button', { name: 'Download as a file' }).click()])
  if (saved.suggestedFilename() !== 'I-1-show-the-return-reason-on-the-invoice.md') throw new Error(saved.suggestedFilename())
})
await scene('A built request is tested alone, and the report has its CI run', async () => {
  improve({ prUrl: 'https://github.com/anchor-g/mono/pull/14734' })
  await page.reload()
  await request.getByRole('button', { name: 'Test it on demo' }).click()
  const report = page.getByRole('region', { name: 'Report of the test on demo' })
  await report.getByText(/4\/4 passed/).waitFor({ timeout: 30_000 })
  await report.getByRole('link', { name: 'CI run' }).waitFor()
  await report.getByRole('button', { name: 'Details' }).click()
  await see('Test cases', dialog)
  await dialog.getByText("Setup and Claude's full answer").click()
  await dialog.getByText('One returned invoice').waitFor()
  await dialog.getByRole('button', { name: 'Done' }).click()
})
await scene('What does not interest you is archived, and can be put back', async () => {
  await request.getByRole('button', { name: 'Not interested' }).click()
  await request.getByRole('button', { name: 'Put it back' }).waitFor()
  await go('/?at=work')
  await page.getByRole('button', { name: /^Show: / }).click()
  await page.getByRole('button', { name: 'Archived', exact: true }).click()
  await page.getByRole('link', { name: /Show the return reason/ }).click()
  await request.getByRole('button', { name: 'Put it back' }).click()
  await request.getByRole('button', { name: 'Not interested' }).waitFor()
})
await scene('A report in the old long form can be rewritten short', async () => {
  const jobs = path.join(process.env.E2E_SANDBOX, 'data', 'jobs.json')
  const stored = JSON.parse(readFileSync(jobs, 'utf8'))
  const long = stored.jobs.find((job) => job.kind === 'devtest' && !job.input.scope)
  long.result.bugs[0].summary = ''
  long.sessionId = '11111111-1111-4111-8111-111111111111'
  long.cwd = '/tmp'
  writeFileSync(jobs, JSON.stringify(stored))
  await go('/?item=feature:ANCR-5737')
  await page.getByRole('region', { name: 'Report of the test on demo' }).getByRole('button', { name: 'Write it shorter' }).click()
  await see('Returning twice shows nothing at all.')
})
await finish()
