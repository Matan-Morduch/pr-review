// Claude on the project says that a bug and a question of the test on demo are settled: their rows then say where the fix is, and a skip sends no message.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { answers, outward } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

const jobs = JSON.parse(readFileSync(path.join(process.env.E2E_SANDBOX ?? '', 'data', 'jobs.json'), 'utf8')).jobs
const test = jobs.findLast((job) => job.kind === 'devtest' && job.ticket === 'ANCR-5737' && !job.input.scope)
const [bug] = test.result.bugs
const [settledQuestion, skipped] = test.result.questions
answers([{ match: 'The blank page is fixed', text: `Noted.\n<test-settled item="${test.id}:B0" pr="14734">The page loads again</test-settled>\n<test-settled item="${test.id}:Q0">No, refund the paid part first</test-settled>` }])

const { page, scene, see, go, api, finish } = await startFlow('settled-fixes')
const waiting = page.getByRole('region', { name: 'Waiting on you' })
const row = (text) => waiting.locator('li', { hasText: text })
const toClaude = () => outward().filter((entry) => entry.to === 'claude')

await scene('Skip only hides the question: Claude gets no message', async () => {
  await go('/?item=feature:ANCR-5737')
  const before = toClaude().length
  await row(skipped).getByRole('button', { name: 'Skip' }).click()
  await row(skipped).waitFor({ state: 'hidden' })
  await page.waitForTimeout(1500)
  if (toClaude().length !== before) throw new Error('A skip sent Claude a message')
})
await scene('What was settled in the chat says where its fix is, and asks for no ticket', async () => {
  await see('make a ticket for it', row(bug.title))
  await page.getByLabel('Message').fill('The blank page is fixed in #14734, and a partly paid invoice is not returnable.')
  await page.getByLabel('Chat with Claude').getByRole('button', { name: 'Send', exact: true }).click()
  await row(bug.title).getByText('Fixed in #14734').waitFor({ timeout: 30_000 })
  await see('Settled: No, refund the paid part first', row(settledQuestion))
  await page.getByRole('button', { name: `Create ${test.result.bugs.length - 1} tickets…` }).waitFor()
  const prompt = toClaude().findLast((entry) => /The blank page is fixed/.test(entry.prompt)).prompt
  if (!prompt.includes(`${test.id}:B0 bug: ${bug.title}`) || prompt.includes(`question: ${skipped}`)) throw new Error('Claude must hear what is open, and not what you skipped')
})
await scene('The next test hears what was decided and what was fixed since', async () => {
  await api('/jobs?ticket=ANCR-5737', { kind: 'devtest', subject: 'ANCR-5737', input: {} })
  let prompt
  for (let tries = 0; tries < 60 && !prompt; tries += 1) {
    prompt = toClaude().findLast((entry) => /Dev test project ANCR-5737/.test(entry.prompt))?.prompt
    await page.waitForTimeout(250)
  }
  for (const text of ['do not ask them again', skipped, `- ${bug.title} (#14734)`]) if (!prompt?.includes(text)) throw new Error(`The test does not hear: ${text}`)
})
await finish()
