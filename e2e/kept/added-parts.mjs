// Waiting on you is one list. Parts that Claude started from the chat are in the list of the feature, with what Claude asks there, and hold back Ship until they are done or not needed.
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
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

await scene('A part added in the chat is in the list, with the question Claude asks', async () => {
  await go('/?item=feature:ANCR-5737')
  await see('Waits for you', row('Part 12 Delete old draft'))
  await see('Should the return also delete the old draft? · asked 18 h ago on dev-vm', row('Part 12 Delete old draft'))
  await see('Stuck', row('Part 11 Silent returns'))
  await see('its conversation on dev-vm is closed and there is no PR · started 8 days ago', row('Part 11 Silent returns'))
  await see('look at the stuck Part 11', next)
  if (await page.getByText('Parts at once').count()) throw new Error('Every planned part is built, so nothing is left to start at once')
})
await scene('Waiting on you is one list: its first line is the Next card, and a long list folds', async () => {
  const list = page.locator('section, div').filter({ has: page.getByText(/^Waiting on you/) }).last().locator('xpath=following::*[contains(@class,"sf-row")][1]')
  await see('Look at the stuck Part 11', list)
  await see('its conversation on dev-vm is closed', list)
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
  await dialog.getByRole('button', { name: 'Ask Claude on the project' }).click()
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
  await see('Claude got your answer', page)
  const told = readFileSync(path.join(root, 'outward.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((entry) => entry.to === 'herdr')
  const keys = told.findIndex((entry) => entry.args.join(' ') === 'agent send-keys ancr-5737-s12 esc')
  const prompt = told.findIndex((entry) => entry.args[1] === 'prompt' && entry.args[2] === 'ancr-5737-s12' && entry.args[3].includes('Keep it. Only for 30 days'))
  if (keys < 0 || prompt < keys) throw new Error('The answer did not follow the closed question')
  await page.locator('.sf-row', { hasText: 'Answer Claude on Part 12' }).waitFor({ state: 'hidden' })
  const { decisions } = await api('/decisions?ticket=ANCR-5737&work=w-aaaa00005737')
  if (!decisions.some((entry) => entry.from === 'Part 12' && entry.answer === 'Keep it. Only for 30 days')) throw new Error('The decisions do not have the answer')
})

// The same part again, now stopped, then with a permission question, then a session that belongs to no project.
const talk = (uuid, content) => JSON.stringify({ type: 'assistant', uuid, timestamp: ago(3 * 3_600_000), message: { id: uuid, content } })
const long = Array.from({ length: 24 }, (_, at) => `${at + 1}. Line ${at + 1} of what is left, which is long enough to fold the message on the page when all of it stands there at once.\n\n`).join('')
const sent = () => readFileSync(path.join(root, 'outward.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((entry) => entry.to === 'herdr').map((entry) => entry.args.slice(1).join(' '))
const herdrIs = (agent, lines) => {
  const file = path.join(logs, 'one.jsonl')
  writeFileSync(file, `${lines.join('\n')}\n`)
  utimesSync(file, new Date(Date.now() - 3 * 3_600_000), new Date(Date.now() - 3 * 3_600_000))
  writeFileSync(path.join(root, 'herdr.json'), JSON.stringify({ 'dev-vm': [{ name: 'ancr-5737-s12', agent: 'claude', cwd, pane_id: 'p-12', ...agent }] }))
}
const openPart = async (label) => {
  const button = row('Part 12 Delete old draft').last().getByRole('button', { name: label })
  for (let tries = 0; tries < 12 && !(await button.isVisible().catch(() => false)); tries += 1) {
    await page.waitForTimeout(5000)
    await go('/?item=feature:ANCR-5737')
    await row('Part 12 Delete old draft').last().waitFor()
  }
  await button.click()
}
await scene('A part whose Claude stopped shows what it said last, and Go on goes to that very conversation', async () => {
  herdrIs({ agent_status: 'idle', terminal_title_stripped: 'Delete old draft' }, [talk('a1', [{ type: 'text', text: `**The draft is deleted now.** Two tests are red:\n\n${long}` }]), talk('a2', [{ type: 'tool_use', id: 't9', name: 'Bash', input: { command: 'go test ./drafts/...', description: 'Run the draft tests' } }])])
  await openPart('Look…')
  await dialog.locator('strong', { hasText: 'The draft is deleted now.' }).waitFor()
  await see('Did last: Bash Run the draft tests', dialog)
  if (await dialog.getByText('Line 24 of what is left').count()) throw new Error('A long message is not folded')
  await dialog.getByRole('button', { name: 'Show all of it' }).click()
  await see('Line 24 of what is left', dialog)
  await dialog.getByRole('button', { name: 'Show less' }).click()
  await dialog.getByRole('button', { name: 'Give it to Claude on the project' }).waitFor()
  if (await dialog.getByText(/terminal|herdr/i).count()) throw new Error('The sheet still speaks of a terminal')
})
await scene('Your own words are kept when the sheet closes, and are sent once', async () => {
  await dialog.getByLabel('Your message to Claude').fill('Fix the two red tests first')
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
  await openPart('Look…')
  await dialog.getByLabel('Your message to Claude').waitFor()
  if ((await dialog.getByLabel('Your message to Claude').inputValue()) !== 'Fix the two red tests first') throw new Error('The half-written message is gone')
  await dialog.getByRole('button', { name: 'Send and go on' }).click()
  await see('Claude got your message', page)
  const prompts = sent().filter((line) => line.startsWith('prompt ancr-5737-s12 Fix the two red tests first'))
  if (prompts.length !== 1) throw new Error(`Sent ${prompts.length} times`)
})
const command = 'rm -rf drafts/old && go test ./drafts/...'
const permission = { agent_status: 'blocked', asks: { text: `Bash command\n\n  ${command}\n  Remove the old folder\n\nDo you want to proceed?`, choices: ['Yes', "Yes, and don't ask again for: rm", 'No'] } }
await scene('A permission question shows exactly what is allowed, and what allows more is folded', async () => {
  herdrIs(permission, [talk('b1', [{ type: 'tool_use', id: 't10', name: 'Bash', input: { command, description: 'Remove the old folder' } }])])
  await openPart('Answer…')
  await see(command, dialog)
  await dialog.getByRole('button', { name: 'Yes, this once' }).waitFor()
  if (await dialog.getByRole('button', { name: /ask again/ }).isVisible()) throw new Error('The answer that allows more is not folded')
  if (sent().some((line) => line.endsWith('enter'))) throw new Error('Something was answered without a click')
})
await scene('Yes, this once presses that one choice', async () => {
  await dialog.getByRole('button', { name: 'Yes, this once' }).click()
  await see('Claude got your answer', page)
  if (sent().filter((line) => line === 'send-keys ancr-5737-s12 enter').length !== 1) throw new Error('Enter was not pressed once')
})
const screenFile = (name) => readFileSync(path.resolve(import.meta.dirname, '../../src/hub/fixtures/claude-screens', `${name}.txt`), 'utf8')
const lastPrompt = () => sent().findLast((line) => line.startsWith('prompt ancr-5737-s12')) ?? ''
await scene('A question that is only on the screen shows its choices with their explanations, never "Type something else"', async () => {
  herdrIs({ agent_status: 'blocked', asks: { pages: [screenFile('question-long')] } }, [talk('c1', [{ type: 'text', text: 'One thing to decide first.' }])])
  await openPart('Answer…')
  await dialog.locator('label b', { hasText: 'Delete them (Recommended)' }).waitFor()
  await see('Retains every draft for audit trails', dialog.locator('label small'))
  if (await dialog.getByText(/Type something else|Say no/).count()) throw new Error('The sheet offers the entry of the terminal, or a no')
  await dialog.getByLabel('Keep them').check()
})
await scene('Its answer goes out as an answer, not as a no', async () => {
  await dialog.getByRole('button', { name: 'Send to Claude' }).click()
  await see('Claude got your answer', page)
  if (!/My answer to what you just asked.*Keep them/.test(lastPrompt()) || /said no/.test(lastPrompt())) throw new Error(lastPrompt())
})
await scene('Several questions at once are all read, with checkboxes where more than one may be picked', async () => {
  herdrIs({ agent_status: 'blocked', asks: { pages: ['tabs-1', 'tabs-2', 'tabs-review'].map(screenFile) } }, [talk('d1', [{ type: 'text', text: 'Two things.' }])])
  await openPart('Answer…')
  await see('Claude asks 2 questions at once: Colour, Sizes.', dialog)
  await dialog.getByRole('button', { name: 'Show all 2 questions' }).click()
  await dialog.getByLabel('Green').check()
  if (await dialog.getByRole('button', { name: 'Send to Claude' }).isEnabled()) throw new Error('Half an answer can be sent')
  await dialog.getByLabel('Small').check()
  await dialog.getByLabel('Large').check()
})
await scene('All answers go out together', async () => {
  await dialog.getByRole('button', { name: 'Send to Claude' }).click()
  await see('Claude got your answer', page)
  if (!lastPrompt().includes('(1) Which colour should the button get?: Green (2) Which sizes may it have?: Small, Large')) throw new Error(lastPrompt())
})
await scene('A question that does not fit on the screen takes your own words', async () => {
  herdrIs({ agent_status: 'blocked', asks: { pages: [screenFile('question-cut')] } }, [talk('e1', [{ type: 'text', text: 'A long one.' }])])
  await openPart('Answer…')
  await see('Only a part of it can be read from here.', dialog)
  await dialog.getByLabel('Your answer').fill('Not now')
  await dialog.getByRole('button', { name: 'Send to Claude' }).click()
  await see('Claude got your answer', page)
  if (!/My answer.*Not now/.test(lastPrompt())) throw new Error(lastPrompt())
})
await scene('A conversation that belongs to no project opens the same sheet from Activity, with Stop', async () => {
  writeFileSync(path.join(root, 'herdr.json'), JSON.stringify({ 'dev-vm': [{ name: 'my-spike', agent: 'claude', agent_status: 'working', cwd, pane_id: 'p-13', terminal_title_stripped: 'Try the new queue' }] }))
  const line = page.locator('.sf-row', { hasText: 'Try the new queue' }).first()
  for (let tries = 0; tries < 12 && !(await line.isVisible().catch(() => false)); tries += 1) {
    await go('/?at=activity')
    await page.waitForTimeout(5000)
  }
  await line.getByRole('button', { name: 'Open', exact: true }).click()
  await dialog.getByRole('button', { name: 'Stop', exact: true }).click()
  await dialog.getByRole('button', { name: 'Go on', exact: true }).waitFor()
  if (!sent().includes('send-keys my-spike esc')) throw new Error('Stop did not reach it')
})
await scene('A conversation started outside the app goes on here as a task', async () => {
  const { machines } = await api('/activity/machines?fresh=1')
  const notes = machines.find((machine) => machine.id === 'dev-vm').claude.find((session) => session.name === 'Weekly notes')
  const folder = path.join(root, 'home', 'dev-vm', '.claude', 'projects', notes.folder.replace(/[^A-Za-z0-9]/g, '-'))
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(folder, `${notes.sessionId}.jsonl`), `${talk('n1', [{ type: 'text', text: 'The notes of last week are ready.' }])}\n`)
  await go('/?at=settings&section=machines')
  await page.getByRole('button', { name: /Claude conversations? on dev-vm|dev-vm.*conversation/i }).first().click()
  await page.getByRole('button', { name: 'Go on with it here' }).first().click()
  await see('The notes of last week are ready.')
  await see('Weekly notes')
})
await finish()
