// Waiting on you is one list. Parts that Claude started from the chat are in the list of the feature, with what their terminals ask, and hold back Ship until they are done or not needed.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { answers, changeData } from '../answers.mjs'
import { startFlow } from '../factory/scene.mjs'

answers([{ match: 'is stuck: Claude stopped without a PR', text: 'I go on with Part 11 on its branch.' }])
const { page, scene, see, go, api, finish } = await startFlow('added-parts')
const root = process.env.E2E_SANDBOX ?? ''
const dialog = page.getByRole('dialog')
const row = (name) => page.locator('.sf-row', { hasText: name })
const next = page.locator('.sf-next')
const DAY = 86_400_000
const ago = (ms) => new Date(Date.now() - ms).toISOString()

const cwd = path.join(root, 'home', 'dev-vm', 'pr-review-work', 'sessions', 'ancr-5737-s12')
const logs = path.join(root, 'home', 'dev-vm', '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'))
mkdirSync(logs, { recursive: true })
const question = { question: 'Should the return also delete the old draft?', options: [{ label: 'Delete it' }, { label: 'Keep it' }] }
writeFileSync(path.join(logs, 'one.jsonl'), `${JSON.stringify({ type: 'assistant', timestamp: ago(18 * 3_600_000), message: { content: [{ type: 'tool_use', id: 't1', name: 'AskUserQuestion', input: { questions: [question] } }] } })}\n`)
writeFileSync(path.join(root, 'herdr.json'), JSON.stringify({ 'dev-vm': [{ name: 'ancr-5737-s12', agent: 'claude', agent_status: 'blocked', cwd, pane_id: 'p-12' }] }))
changeData('work/w-aaaa00005737.json', (item) => {
  const session = (part, words, at) => ({ name: `ancr-5737-${part}`, machine: 'dev-vm', branch: `ancr-5737-${part}-${words}`, at })
  item.sessions = [session('s11', 'silent-returns', ago(8 * DAY)), session('s12', 'delete-old-draft', ago(20 * 3_600_000))]
})
await api('/inbox')

await scene('A part added in the chat is in the list, with the question of its terminal', async () => {
  await go('/?item=feature:ANCR-5737')
  await see('Waits for you', row('Part 12 Delete old draft'))
  await see('Should the return also delete the old draft? · asked 18 h ago on dev-vm', row('Part 12 Delete old draft'))
  await see('Stuck', row('Part 11 Silent returns'))
  await see('its terminal on dev-vm is closed and there is no PR · started 8 days ago', row('Part 11 Silent returns'))
  await see('look at the stuck Part 11', next)
  if (await page.getByText('Parts at once').count()) throw new Error('Every planned part is built, so nothing is left to start at once')
})
await scene('Waiting on you is one list: its first line is the Next card, and a long list folds', async () => {
  const list = page.locator('section, div').filter({ has: page.getByText(/^Waiting on you/) }).last().locator('xpath=following::*[contains(@class,"sf-row")][1]')
  await see('Look at the stuck Part 11', list)
  await see('its terminal on dev-vm is closed', list)
  const all = page.getByRole('button', { name: 'Show every step that waits on you' })
  const before = await page.locator('.sf-row').count()
  await all.click()
  await page.getByRole('button', { name: 'Show fewer steps that wait on you' }).waitFor()
  if ((await page.locator('.sf-row').count()) <= before) throw new Error('Show does not add the lines that were folded')
  await page.getByRole('button', { name: 'Show fewer steps that wait on you' }).click()
})
await scene('Answer shows the question, its choices and how to reach the terminal', async () => {
  await row('Part 12 Delete old draft').getByRole('button', { name: 'Answer…' }).click()
  await see('Keep it', dialog)
  await see('herdr agent attach ancr-5737-s12', dialog)
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
  await dialog.waitFor({ state: 'hidden' })
})
await scene('A part you do not need leaves the list, and Undo brings it back', async () => {
  const stuck = row('Part 11 Silent returns')
  await stuck.getByRole('button', { name: 'Look…' }).click()
  await dialog.getByRole('button', { name: 'Not needed' }).click()
  await stuck.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Undo' }).click()
  await stuck.waitFor()
})
await scene('A stuck part goes back to Claude on the project with one click', async () => {
  await row('Part 11 Silent returns').getByRole('button', { name: 'Look…' }).click()
  await dialog.getByRole('button', { name: 'Ask Claude to go on with it' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await see('Part 11 Silent returns is stuck', page.getByLabel('Chat with Claude'))
})
await finish()
