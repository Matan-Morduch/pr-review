import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { HERDR_SCRIPT } from '../../server/herdrScript'

const ask = (id: string, question: string) => ({ type: 'assistant', timestamp: '2026-12-30T17:47:44.000Z', message: { content: [{ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions: [{ question, options: [{ label: 'Delete it' }, { label: 'Keep it' }] }] } }] } })
const answered = (id: string) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'Delete it' }] } })

const agentsWith = (status: string, log: object[]) => {
  const home = mkdtempSync(path.join(tmpdir(), 'herdr-script-'))
  const folder = path.join(home, '.claude', 'projects', '-work-ab-1-s12')
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(folder, 'one.jsonl'), ['cut off line"}', ...log.map((entry) => JSON.stringify(entry))].join('\n'))
  const herdr = path.join(home, 'herdr')
  writeFileSync(herdr, `#!/bin/sh\necho '${JSON.stringify({ result: { agents: [{ name: 'ab-1-s12', agent_status: status, cwd: '/work/ab-1-s12' }, { name: 'gone', agent_status: 'done', cwd: '/nowhere' }] } })}'\n`)
  chmodSync(herdr, 0o755)
  const out = execFileSync(process.execPath, ['-'], { input: HERDR_SCRIPT, encoding: 'utf8', env: { HOME: home, PATH: `${home}:/bin:/usr/bin` } })
  return JSON.parse(out.split('\n@@RESULT@@')[1]).agents
}

it('a blocked session brings the question it waits on, with its choices', () => {
  const [agent, gone] = agentsWith('blocked', [ask('t1', 'Old one?'), answered('t1'), ask('t2', 'Delete the field?')])
  expect(agent.ask).toEqual({ at: '2026-12-30T17:47:44.000Z', questions: [{ question: 'Delete the field?', options: ['Delete it', 'Keep it'] }] })
  expect(Date.parse(agent.last_at)).toBeGreaterThan(0)
  expect(gone).toEqual({ name: 'gone', agent_status: 'done', cwd: '/nowhere' })
})

it('an answered question is not a question any more, and a working session is not read', () => {
  expect(agentsWith('blocked', [ask('t1', 'Old one?'), answered('t1')])[0].ask).toBeNull()
  expect(agentsWith('working', [ask('t1', 'Old one?')])[0].ask).toBeUndefined()
})
