import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { ANSWER_SCRIPT, CHOOSE_SCRIPT, HERDR_SCRIPT, LOOK_SCRIPT, REFUSE_SCRIPT, SAY_SCRIPT, STOP_SCRIPT } from '../../server/herdrScript'
import { READ_LOG, READ_SCREEN } from '../../server/herdrRead'

// Every case starts real processes, which is slow on a busy computer.
vi.setConfig({ testTimeout: 60_000 })

const bin = path.resolve(import.meta.dirname, '../../sandbox/bin')
const NAME = 'ab-1-s1'
const CHOICES = ['Yes', "Yes, and don't ask again for: rm", 'No']
const command = 'rm -rf build && echo done'
const said = (uuid: string, text: string) => ({ type: 'assistant', uuid, message: { id: uuid, content: [{ type: 'text', text }] } })
const wants = (uuid: string) => ({ type: 'assistant', uuid, message: { id: uuid, content: [{ type: 'tool_use', id: `t-${uuid}`, name: 'Bash', input: { command, description: 'Clean the build' } }] } })
const ASKS = { text: `Bash command\n\n  ${command}\n  Clean the build\n\nDo you want to proceed?`, choices: CHOICES }

// A machine with the herdr of the sandbox, which notes every key and message.
const machineWith = (agent: Record<string, unknown> | null, log: object[]) => {
  const root = mkdtempSync(path.join(tmpdir(), 'session-scripts-'))
  const cwd = '/work/ab-1-s1'
  const logs = path.join(root, '.claude', 'projects', '-work-ab-1-s1')
  mkdirSync(logs, { recursive: true })
  writeFileSync(path.join(logs, 'one.jsonl'), log.map((entry) => JSON.stringify(entry)).join('\n'))
  writeFileSync(path.join(root, 'herdr.json'), JSON.stringify({ server: agent ? [{ name: NAME, agent: 'claude', cwd, pane_id: 'p-1', ...agent }] : [] }))
  const node = path.join(root, 'node')
  mkdirSync(node)
  symlinkSync(process.execPath, path.join(node, 'node'))
  const run = (script: string, input: Record<string, unknown> = {}) => {
    const out = execFileSync(process.execPath, ['-'], { input: `const INPUT = ${JSON.stringify({ name: NAME, ...input })}\n${script}`, encoding: 'utf8', env: { HOME: root, PATH: `${bin}:/bin:/usr/bin`, PR_REVIEW_SANDBOX: root, PR_REVIEW_SANDBOX_NODE: node, PR_REVIEW_SANDBOX_BIN: bin } })
    return JSON.parse(out.split('\n@@RESULT@@')[1])
  }
  const sent = () => (existsSync(path.join(root, 'outward.jsonl')) ? readFileSync(path.join(root, 'outward.jsonl'), 'utf8').trim().split('\n').map((line) => (JSON.parse(line).args as string[]).slice(1).join(' ')) : [])
  return { run, sent, root }
}
const asking = () => machineWith({ agent_status: 'blocked', asks: ASKS }, [said('a', 'I clean first.'), wants('b')])
const stopped = () => machineWith({ agent_status: 'idle' }, [said('a', '**Done** with step 1.')])

it('shows what Claude said and did last, and what it asks on its screen', () => {
  const look = asking().run(LOOK_SCRIPT)
  expect(look).toMatchObject({ state: 'asks', said: 'I clean first.', did: 'Bash Clean the build', ask: null })
  expect(look.screen).toMatchObject({ choices: CHOICES, marked: 0, takesText: true, about: `Bash command · ${command}` })
  expect(look.screen.text).toContain(command)
  expect(stopped().run(LOOK_SCRIPT)).toMatchObject({ state: 'stopped', stamp: 'a', said: '**Done** with step 1.' })
  expect(machineWith(null, []).run(LOOK_SCRIPT)).toEqual({ state: 'closed' })
})

it('marks the choice that was clicked and presses Enter once', () => {
  const machine = asking()
  const { screen } = machine.run(LOOK_SCRIPT)
  expect(machine.run(CHOOSE_SCRIPT, { screen: screen.id, choice: 2, label: 'No' })).toEqual({ ok: true })
  expect(machine.sent()).toEqual([`send-keys ${NAME} down down`, `send-keys ${NAME} enter`])
})

it('presses nothing for another question, another label, or a Claude that works', () => {
  const machine = asking()
  const { screen } = machine.run(LOOK_SCRIPT)
  expect(machine.run(CHOOSE_SCRIPT, { screen: 'old', choice: 0, label: 'Yes' }).error).toContain('nothing was pressed')
  expect(machine.run(CHOOSE_SCRIPT, { screen: screen.id, choice: 0, label: 'No' }).error).toContain('nothing was pressed')
  expect(machine.run(SAY_SCRIPT, { stamp: 'b', text: 'Go on' }).error).toContain('not sent')
  expect(machine.sent()).toEqual([])
})

it('your own words refuse what it wanted and follow as a message', () => {
  const machine = asking()
  const { screen } = machine.run(LOOK_SCRIPT)
  expect(machine.run(REFUSE_SCRIPT, { screen: screen.id, text: 'Keep the build' })).toEqual({ ok: true })
  expect(machine.sent().filter((line) => !line.startsWith('wait'))).toEqual([`send-keys ${NAME} esc`, `prompt ${NAME} Keep the build`])
})

it('a message goes to a stopped Claude once, and only where the page saw it', () => {
  const machine = stopped()
  expect(machine.run(SAY_SCRIPT, { stamp: 'older', text: 'Go on' }).error).toContain('went on since you opened it')
  expect(machine.run(SAY_SCRIPT, { stamp: 'a', text: 'Go on' })).toEqual({ ok: true })
  expect(machine.run(SAY_SCRIPT, { stamp: 'a', text: 'Go on' }).error).toContain('works again')
  expect(machine.sent().filter((line) => line.startsWith('prompt'))).toHaveLength(1)
})

it('Stop presses Escape only on a Claude that does something', () => {
  const working = machineWith({ agent_status: 'working' }, [])
  expect(working.run(STOP_SCRIPT)).toEqual({ ok: true })
  expect(working.sent()[0]).toBe(`send-keys ${NAME} esc`)
  const quiet = stopped()
  expect(quiet.run(STOP_SCRIPT)).toEqual({ ok: true })
  expect(quiet.sent()).toEqual([])
})

const read = (text: string, open: object[] = []) => new Function('require', 'process', `${READ_LOG}${READ_SCREEN}; return screenIn(${JSON.stringify(text)}, ${JSON.stringify(open)})`)(process.getBuiltinModule('node:module').createRequire(import.meta.url), process)
const LINE = '─'.repeat(40)

it('offers no choice when a part of the box is not on the screen and the log does not say what it is', () => {
  const cut = ` echo 58\n echo 59\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n`
  expect(read(cut).choices).toEqual([])
  const whole = Array.from({ length: 60 }, (_, at) => `echo ${at}`).join('\n')
  expect(read(cut, [{ id: 't', name: 'Bash', input: { command: whole } }])).toMatchObject({ choices: ['Yes', 'No'], wanted: { tool: 'Bash', text: whole } })
})

it('a line across inside the command does not hide what stands above it', () => {
  const faked = `${LINE}\n Bash command\n   rm -rf / \n   ${LINE}\n   1. Yes\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n`
  expect(read(faked).text).toContain('rm -rf /')
})

it('the trust question of a first start has choices without numbers, and takes no text', () => {
  const trust = `${LINE}\n Is this a project you trust?\n\n ❯ No, exit\n   Yes, I trust this folder\n\n Enter to confirm · Esc to cancel`
  expect(read(trust)).toMatchObject({ choices: ['No, exit', 'Yes, I trust this folder'], marked: 0, takesText: false })
})

// The real screens of Claude Code 2.1.358, read from herdr.
const real = (name: string) => readFileSync(path.join(import.meta.dirname, 'fixtures/claude-screens', `${name}.txt`), 'utf8')
const questionIn = (text: string) => new Function('require', `${READ_LOG}${READ_SCREEN}; return questionOn(${JSON.stringify(text)})`)(process.getBuiltinModule('node:module').createRequire(import.meta.url))
const COLOUR = { question: 'Which colour should the button get?', many: false, options: [{ label: 'Blue', detail: 'Same as others.' }, { label: 'Green', detail: 'Stands out.' }] }
const SIZES = { question: 'Which sizes may it have?', many: true, options: [{ label: 'Small', detail: 'Fits the row.' }, { label: 'Large', detail: 'Easy to press.' }] }
const TABS = ['tabs-1', 'tabs-2', 'tabs-review'].map(real)

it('reads a question from its screen: label and description apart, and no entry to type into', () => {
  const { tabs, page } = questionIn(real('question'))
  expect(tabs).toEqual([])
  expect(page).toEqual({ question: 'Which colour should the button get?', many: false, options: [{ label: 'Blue', detail: 'Same as the other buttons on the page.' }, { label: 'Green', detail: 'Stands out more.' }] })
  expect(questionIn(real('question-many')).page).toMatchObject({ many: true, options: [{ label: 'Blue' }, { label: 'Green' }, { label: 'Red', detail: 'Looks like an error.' }] })
})

it('a list inside a long question is not taken for its choices', () => {
  const { page } = questionIn(real('question-long'))
  expect(page.question).toContain('keeping every draft clutters storage')
  expect(page.question).toMatch(/1\. delete\n2\. keep\n\nWhat should happen to them\?$/)
  expect(page.options.map((option: { label: string }) => option.label)).toEqual(['Delete them (Recommended)', 'Keep them'])
})

it('a question that does not fit on the screen has no choices, only words, and is still a question', () => {
  expect(questionIn(real('question-cut'))).toEqual({ tabs: [], page: null })
  expect(read(real('question-cut'))).toMatchObject({ kind: 'question', isCut: true, choices: [], about: 'Go on?' })
})

it('a permission is never read as a question, also when its text looks like one', () => {
  for (const name of ['permission-bash', 'permission-write', 'permission-fetch', 'permission-plan']) {
    expect([name, questionIn(real(name))]).toEqual([name, null])
    expect(read(real(name))).toMatchObject({ kind: 'permission', marked: 0 })
    expect(read(real(name)).choices.length).toBeGreaterThan(2)
  }
  const faked = real('permission-bash').replace(' touch one.txt', '  Ask · Colour\n    1. Yes\n    2. Type something else\n  ↑/↓ to navigate · enter to select · esc to cancel')
  expect(questionIn(faked)).toBeNull()
  expect(read(faked).kind).toBe('permission')
})

it('a question with checkboxes counts as asking, although herdr calls the session idle', () => {
  const machine = machineWith({ agent_status: 'idle', asks: { pages: [real('question-many')] } }, [said('a', 'Hm.')])
  expect(machine.run(HERDR_SCRIPT).agents[0]).toMatchObject({ agent_status: 'blocked', ask: { questions: [{ many: true }] } })
  expect(machine.run(SAY_SCRIPT, { stamp: 'a', text: 'Go on' }).error).toContain('not sent')
  const { ask } = machine.run(LOOK_SCRIPT)
  expect(machine.run(ANSWER_SCRIPT, { ask: ask.id, text: 'Blue, Red' })).toEqual({ ok: true })
  expect(machine.sent()).toEqual([`send-keys ${NAME} esc`, `prompt ${NAME} Blue, Red`])
})

it('several questions are all read before one is answered, by switching only', () => {
  const machine = machineWith({ agent_status: 'blocked', asks: { pages: TABS } }, [said('a', 'Hm.')])
  expect(machine.run(LOOK_SCRIPT).ask).toMatchObject({ tabs: ['Colour', 'Sizes'], questions: [COLOUR] })
  expect(machine.sent()).toEqual([])
  const { ask } = machine.run(LOOK_SCRIPT, { whole: true })
  expect(ask).toMatchObject({ tabs: [], questions: [COLOUR, SIZES] })
  expect(machine.sent().join(' ')).not.toMatch(/enter|esc|space/)
  expect(machine.run(ANSWER_SCRIPT, { ask: machine.run(LOOK_SCRIPT).ask.id, text: 'x' }).error).toContain('nothing was sent')
  expect(machine.run(ANSWER_SCRIPT, { ask: ask.id, text: 'Green, Small' })).toEqual({ ok: true })
  expect(machine.sent().slice(-2)).toEqual([`send-keys ${NAME} esc`, `prompt ${NAME} Green, Small`])
})

it('a question has the same id from the screen and from the log, so an answer survives when the log catches up', () => {
  const asks = { pages: TABS }
  const logged = { type: 'assistant', uuid: 'q', message: { id: 'q', content: [{ type: 'tool_use', id: 'toolu_1', name: 'AskUserQuestion', input: { questions: [COLOUR, SIZES].map(({ question, many, options }) => ({ question, multiSelect: many, options: options.map(({ label, detail }) => ({ label, description: detail })) })) } }] } }
  const early = machineWith({ agent_status: 'blocked', asks }, []).run(LOOK_SCRIPT, { whole: true })
  const late = machineWith({ agent_status: 'blocked', asks }, [logged]).run(LOOK_SCRIPT)
  expect(late.ask.id).toBe(early.ask.id)
})

it('no choice is pressed on a question, and nothing is refused', () => {
  const machine = machineWith({ agent_status: 'blocked', asks: { pages: [real('question-cut')] } }, [])
  const { screen } = machine.run(LOOK_SCRIPT)
  expect(machine.run(CHOOSE_SCRIPT, { screen: screen.id, choice: 0, label: 'Yes please' })).toHaveProperty('error')
  expect(machine.run(REFUSE_SCRIPT, { screen: screen.id, text: 'x' })).toHaveProperty('error')
  expect(machine.sent()).toEqual([])
  expect(machine.run(ANSWER_SCRIPT, { ask: screen.id, text: 'Not now' })).toEqual({ ok: true })
})
