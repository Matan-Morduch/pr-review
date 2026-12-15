import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import type { OrchestratorMessage } from './orchestrator'
import type { OpenQuestion } from './openQuestions'

// The seeded sandbox with the real server modules: ssh and Claude are fakes.
const root = path.join(mkdtempSync(path.join(tmpdir(), 'questions-')), 'box')
const PROJECT = 'ANCR-5737'
const file = () => path.join(root, 'data', 'orchestrators.json')
type Stored = Record<string, { messages: OrchestratorMessage[]; questions?: OpenQuestion[] }>
const stored = () => JSON.parse(readFileSync(file(), 'utf8')) as Stored
const ASKED = { role: 'claude' as const, at: '2026-12-09T15:41:55.000Z', text: 'What is left:\n- **ANCR-9112 still needs your A or B:** late fees round half up (A) or round down (B).' }

let orchestrator: typeof import('../../server/orchestrator.ts')

beforeAll(async () => {
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  writeFileSync(file(), JSON.stringify({ [PROJECT]: { sessionId: null, cwd: null, machine: null, started: false, fallbackUntil: null, messages: [{ role: 'me', text: 'What is left?', at: '2026-12-09T15:41:00.000Z' }, ASKED] } }))
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
  orchestrator = await import('../../server/orchestrator.ts')
}, 60_000)

describe('open questions on the server', { timeout: 30_000 }, () => {
  it('reads the question from the chat without writing anything', async () => {
    const before = readFileSync(file(), 'utf8')
    const [question] = await orchestrator.allQuestions([PROJECT])
    expect(question).toMatchObject({ ticket: 'ANCR-9112', state: 'open', found: 'chat', options: [{ key: 'A', text: 'late fees round half up' }, { key: 'B', text: 'round down' }] })
    expect((await orchestrator.loadOrchestrator(PROJECT)).questions).toEqual([question])
    expect(readFileSync(file(), 'utf8')).toBe(before)
  })

  it('an answer goes to the lead as your message and marks the question answered, once', async () => {
    const [question] = await orchestrator.allQuestions([PROJECT])
    const view = await orchestrator.answerQuestion(PROJECT, { id: question.id, choice: 'B' })
    expect(view.questions[0]).toMatchObject({ id: question.id, state: 'answered', answer: 'B, round down' })
    expect(stored()[PROJECT].messages.findLast((message) => message.role === 'me')?.text).toBe('My answer to your question about ANCR-9112 ("Late fees round half up (A) or round down (B)?"): B, round down.')
    await expect(orchestrator.answerQuestion(PROJECT, { id: question.id, choice: 'A' })).rejects.toThrow('already answered')
    await vi.waitFor(() => expect(stored()[PROJECT].messages.at(-1)?.role).toBe('claude'), { timeout: 20_000, interval: 100 })
  })

  it('a question you dismiss leaves without a message to the lead', async () => {
    const all = stored()
    writeFileSync(file(), JSON.stringify({ ...all, [PROJECT]: { ...all[PROJECT], questions: [], messages: [ASKED] } }))
    const [question] = await orchestrator.allQuestions([PROJECT])
    const view = await orchestrator.answerQuestion(PROJECT, { id: question.id, dismiss: true })
    expect(view.questions[0]).toMatchObject({ state: 'withdrawn' })
    expect(stored()[PROJECT].messages).toEqual([ASKED])
  })
})
