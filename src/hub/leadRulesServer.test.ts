import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import type { OrchestratorMessage, RulesSent } from './orchestrator'

// The seeded sandbox with the real server modules: ssh and Claude are fakes.
const root = path.join(mkdtempSync(path.join(tmpdir(), 'lead-rules-')), 'box')
const PROJECT = 'ANCR-5737'
const file = (name: string) => path.join(root, 'data', name)
const read = <T>(name: string): T => JSON.parse(readFileSync(file(name), 'utf8')) as T
const stored = () => read<Record<string, { messages: OrchestratorMessage[]; rules?: RulesSent }>>('orchestrators.json')[PROJECT]

let orchestrator: typeof import('../../server/orchestrator.ts')
let work: typeof import('../../server/work.ts')
let decisions: typeof import('../../server/decisionLog.ts')

beforeAll(async () => {
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
  orchestrator = await import('../../server/orchestrator.ts')
  work = await import('../../server/work.ts')
  decisions = await import('../../server/decisionLog.ts')
}, 60_000)

const say = async (text: string) => {
  const before = stored()?.messages.length ?? 0
  await orchestrator.runOrchestrator(PROJECT, { text })
  await vi.waitFor(() => expect(stored().messages.length).toBe(before + 2), { timeout: 20_000, interval: 100 })
}

describe('what goes to Claude on the project with a message', { timeout: 60_000 }, () => {
  it('counts the messages since the full rules, per conversation', async () => {
    await say('First')
    const first = stored().rules
    expect(first).toMatchObject({ sent: 1 })
    await say('Second')
    expect(stored().rules).toEqual({ session: first?.session, sent: 2 })
  })

  it('a new conversation starts with the full rules again', async () => {
    const lead = await work.findLead(PROJECT)
    if (!lead) throw new Error('the sandbox feature has no lead')
    await work.startFreshLead(lead.id)
    const fresh = await work.findLead(PROJECT)
    expect(fresh?.sessionId).not.toBe(stored().rules?.session)
    await say('Third')
    expect(stored().rules).toEqual({ session: fresh?.sessionId, sent: 1 })
  })

  it('a fresh lead is told what was decided, and reading the list writes nothing', async () => {
    const lead = await work.findLead(PROJECT)
    if (!lead) throw new Error('the sandbox feature has no lead')
    writeFileSync(file('devtest-questions.json'), JSON.stringify({ marks: [{ project: PROJECT, job: 'dt', question: 'Is the empty page right?', state: 'answered', answer: 'Yes, keep it', at: '2027-01-01T08:00:00.000Z' }] }))
    const before = readFileSync(file('orchestrators.json'), 'utf8')
    const log = await decisions.loadDecisionLog(PROJECT, lead.id)
    expect(log.decisions[0]).toMatchObject({ from: 'Test on demo', answer: 'Yes, keep it' })
    expect(readFileSync(file('orchestrators.json'), 'utf8')).toBe(before)
    await work.startFreshLead(lead.id)
    const fresh = await work.findLead(PROJECT)
    expect(await work.leadIntro(fresh!, '/tmp')).toContain('Is the empty page right?\n  Yes, keep it')
    expect(await decisions.decisionsTextOf(PROJECT)).toContain('Is the empty page right?\n  Yes, keep it')
  })
})
