import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { ANSWER_SCRIPT, HERDR_SCRIPT } from '../../server/herdrScript'

// Every case starts real processes, which is slow on a busy computer.
vi.setConfig({ testTimeout: 30_000 })

const ask = (id: string, question: string) => ({ type: 'assistant', timestamp: '2026-12-30T17:47:44.000Z', message: { content: [{ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions: [{ question, options: [{ label: 'Delete it' }, { label: 'Keep it' }] }] } }] } })
const answered = (id: string) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'Delete it' }] } })

const agentsWith = (status: string, log: object[]) => {
  const home = mkdtempSync(path.join(tmpdir(), 'herdr-script-'))
  const folder = path.join(home, '.claude', 'projects', '-work-ab-1-s12')
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(folder, 'one.jsonl'), ['cut off line"}', ...log.map((entry) => JSON.stringify(entry))].join('\n'))
  const herdr = path.join(home, 'herdr')
  writeFileSync(herdr, `#!/bin/sh\n[ "$2" = read ] && exit 0\necho '${JSON.stringify({ result: { agents: [{ name: 'ab-1-s12', agent_status: status, cwd: '/work/ab-1-s12' }, { name: 'gone', agent_status: 'done', cwd: '/nowhere' }] } })}'\n`)
  chmodSync(herdr, 0o755)
  const out = execFileSync(process.execPath, ['-'], { input: HERDR_SCRIPT, encoding: 'utf8', env: { HOME: home, PATH: `${home}:/bin:/usr/bin` } })
  return JSON.parse(out.split('\n@@RESULT@@')[1]).agents
}

it('a blocked session brings the question it waits on, with its choices', () => {
  const [agent, gone] = agentsWith('blocked', [ask('t1', 'Old one?'), answered('t1'), ask('t2', 'Delete the field?')])
  expect(agent.ask).toEqual({ id: expect.stringMatching(/^[0-9a-f]{24}$/), tabs: [], at: '2026-12-30T17:47:44.000Z', questions: [{ question: 'Delete the field?', many: false, options: [{ label: 'Delete it', detail: '' }, { label: 'Keep it', detail: '' }] }] })
  expect(Date.parse(agent.last_at)).toBeGreaterThan(0)
  expect(gone).toEqual({ name: 'gone', agent_status: 'done', cwd: '/nowhere' })
})

it('an answered question is not a question any more, and a working session is not read', () => {
  expect(agentsWith('blocked', [ask('t1', 'Old one?'), answered('t1')])[0].ask).toBeNull()
  expect(agentsWith('working', [ask('t1', 'Old one?')])[0].ask).toBeUndefined()
})

// The id of a question comes from its words.
const idOf = (question: string) => createHash('sha256').update(`${question}Delete itKeep it`.replace(/\s+/g, '')).digest('hex').slice(0, 24)

// A herdr that notes what it is told to do.
const answerWith = (status: string, log: object[], over: { promptFails?: boolean } = {}) => {
  const home = mkdtempSync(path.join(tmpdir(), 'herdr-answer-'))
  const folder = path.join(home, '.claude', 'projects', '-work-ab-1-s12')
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(folder, 'one.jsonl'), log.map((entry) => JSON.stringify(entry)).join('\n'))
  const herdr = path.join(home, 'herdr')
  const listed = (now: string) => JSON.stringify({ result: { agents: [{ name: 'ab-1-s12', agent_status: now, cwd: '/work/ab-1-s12' }] } })
  writeFileSync(herdr, `#!/bin/sh\nif [ "$2" = read ]; then exit 0; fi\nif [ "$2" = list ]; then if grep -q esc ${home}/told 2>/dev/null; then echo '${listed('idle')}'; else echo '${listed(status)}'; fi; exit 0; fi\nif [ "$2" = process-info ]; then echo '{"result":{"process_info":{}}}'; exit 0; fi\nprintf '%s|' "$@" >> ${home}/told; echo >> ${home}/told\n${over.promptFails ? 'if [ "$2" = prompt ]; then echo agent_blocked >&2; exit 1; fi\n' : ''}echo '{"result":{}}'\n`)
  chmodSync(herdr, 0o755)
  const input = `const INPUT = ${JSON.stringify({ name: 'ab-1-s12', ask: idOf('Delete the field?'), text: 'My answer: "keep" $HOME; rm x' })}\n${ANSWER_SCRIPT}`
  const out = execFileSync(process.execPath, ['-'], { input, encoding: 'utf8', env: { HOME: home, PATH: `${home}:/bin:/usr/bin` } })
  const told = existsSync(path.join(home, 'told')) ? readFileSync(path.join(home, 'told'), 'utf8').trim().split('\n') : []
  return { result: JSON.parse(out.split('\n@@RESULT@@')[1]), told }
}

it('an answer closes the question and follows as one message, word for word', () => {
  const { result, told } = answerWith('blocked', [ask('t1', 'Delete the field?')])
  expect(result).toEqual({ ok: true })
  expect(told).toEqual(['agent|send-keys|ab-1-s12|esc|', 'agent|prompt|ab-1-s12|My answer: "keep" $HOME; rm x|'])
})

it('nothing is pressed when Claude works, was answered, or asks something else by now', () => {
  for (const [status, log] of [
    ['working', [ask('t1', 'Delete the field?')]],
    ['blocked', [ask('t1', 'Delete the field?'), answered('t1')]],
    ['blocked', [ask('t1', 'Delete the field?'), answered('t1'), ask('t2', 'New?')]],
  ] as [string, object[]][]) {
    const { result, told } = answerWith(status, log)
    expect(result.error).toContain('nothing was sent')
    expect(told).toEqual([])
  }
})

it('an answer that does not arrive says so', () => {
  const { result, told } = answerWith('blocked', [ask('t1', 'Delete the field?')], { promptFails: true })
  expect(result.error).toContain('did not arrive. Look again and write it as a message. The reason: agent_blocked')
  expect(told.filter((line) => line.startsWith('agent|prompt'))).toHaveLength(3)
})
