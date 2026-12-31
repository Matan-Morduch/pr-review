import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { CHOOSE_SCRIPT, LOOK_SCRIPT, REFUSE_SCRIPT, SAY_SCRIPT, STOP_SCRIPT } from '../../server/herdrScript'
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
