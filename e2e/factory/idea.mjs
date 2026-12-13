import { answers, json } from '../answers.mjs'
import { startFlow } from './scene.mjs'

const idea = (change, open) => ({ title: 'Weekly digest of merged fixes', problem: 'Product does not see what was fixed.', keep: ['The merge log'], change: [change], open })
const option = (key, label) => ({ key, label, detail: '' })
answers([
  { match: 'Step: create the Linear ticket', text: json('Created.', { created: 'ANCR-9310' }) },
  { match: 'Step: draft the Linear ticket', text: json('Drafted.', { ticket: { title: 'Weekly digest of merged fixes', description: 'Every Friday, post the merged fixes.' } }) },
  { match: 'every open point into a decision card', text: json('One point is open.', { idea: idea('One line per fix, on Friday', ['Where it goes']), questions: [{ id: 'i1', question: 'Where does the digest go?', why: '', options: [option('1', 'Slack'), option('2', 'Email')], recommended: '1', evidence: '', board: null }] }) },
  { match: 'Friday afternoon', text: json('Added to the page.', { idea: idea('One line per fix, on Friday', ['Where it goes']) }) },
  { match: 'Option 1: Slack', text: json('Worked in.', { questions: [] }) },
])
const { page, scene, see, go, finish } = await startFlow('idea')
const next = page.locator('.sf-next')

await scene('The idea page: what Claude knows on the left, the talk on the right', async () => {
  await go('/?item=work:w-aaaa00000d1e')
  await see('Idea so far')
  await see('keep talking or ask for cards', next)
})
await scene('A detail in the chat changes the page', async () => {
  await page.getByLabel('Message').fill('Friday afternoon, one line per fix.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByLabel('Idea so far').getByText('One line per fix, on Friday').waitFor({ timeout: 20_000 })
})
await scene('Open points become cards', async () => {
  await next.getByRole('button', { name: 'Ask for decision cards' }).click()
  await page.getByRole('radio', { name: /Slack/ }).click({ timeout: 20_000 })
  await next.getByRole('button', { name: 'Write answers (1)' }).click()
})
await scene('Draft ticket writes it, and nothing is sent', async () => {
  await next.getByRole('button', { name: 'Draft ticket' }).click({ timeout: 20_000 })
  await next.getByRole('button', { name: 'Open the draft' }).click({ timeout: 20_000 })
  await see('Nothing is sent yet.')
})
await scene('The draft is yours to edit, and the edit survives a reload', async () => {
  await page.getByLabel('Description').fill('Every Friday, post the merged fixes. Skip empty weeks.')
  await page.reload()
  await next.getByRole('button', { name: 'Open the draft' }).click()
  if (!(await page.getByLabel('Description').inputValue()).includes('Skip empty weeks')) throw new Error('the edit is gone')
  await page.getByRole('button', { name: 'Create in Linear…' }).click()
})
await scene('Linear is written only after a second yes, and the same item becomes a feature', async () => {
  await page.getByRole('button', { name: 'Yes, create it' }).click()
  await page.locator('.sf-item-head').getByText('Feature').waitFor({ timeout: 20_000 })
  await page.locator('.sf-item-head').getByText(/ANCR-9310/).waitFor()
  await page.getByLabel('Conversation').getByText('Friday afternoon').waitFor()
})
await finish()
