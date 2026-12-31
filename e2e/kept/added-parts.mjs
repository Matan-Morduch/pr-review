// Waiting on you is one list. Parts that Claude started from the chat are in the list of the feature, with what their terminals ask, and hold back Ship until they are done or not needed.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
const question = { question: 'Should the return also delete the old draft?', options: [{ label: 'Delete it', description: 'Nobody can open the draft any more.' }, { label: 'Keep it', description: 'The draft stays next to the return.' }] }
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
await scene('Answer shows every choice with its explanation, and needs no terminal', async () => {
  await row('Part 12 Delete old draft').last().getByRole('button', { name: 'Answer…' }).click()
  await see('The draft stays next to the return.', dialog)
  if (await dialog.getByText('herdr agent attach').count()) throw new Error('The sheet still sends you to a terminal')
  if (await dialog.getByRole('button', { name: 'Send to Claude' }).isEnabled()) throw new Error('An empty answer can be sent')
  await dialog.getByLabel('Keep it').check()
  await dialog.getByPlaceholder('Or say it in your own words').fill('Only for 30 days')
})
await scene('The answer reaches Claude, the part goes on, and it is in the decisions', async () => {
  await dialog.getByRole('button', { name: 'Send to Claude' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await see('Claude on Part 12 got your answer', page)
  const told = readFileSync(path.join(root, 'outward.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((entry) => entry.to === 'herdr')
  const keys = told.findIndex((entry) => entry.args.join(' ') === 'agent send-keys ancr-5737-s12 esc')
  const prompt = told.findIndex((entry) => entry.args[1] === 'prompt' && entry.args[2] === 'ancr-5737-s12' && entry.args[3].includes('Keep it. Only for 30 days'))
  if (keys < 0 || prompt < keys) throw new Error('The answer did not follow the closed question')
  await page.locator('.sf-row', { hasText: 'Answer Claude on Part 12' }).waitFor({ state: 'hidden' })
  const { decisions } = await api('/decisions?ticket=ANCR-5737&work=w-aaaa00005737')
  if (!decisions.some((entry) => entry.from === 'Part 12' && entry.answer === 'Keep it. Only for 30 days')) throw new Error('The decisions do not have the answer')
})
await finish()
