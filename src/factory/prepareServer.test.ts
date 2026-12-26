import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import type { RunView } from '../../server/claude.ts'
import { newLevels } from './autopilot'

// The seeded sandbox with the real server modules; only the run itself is a fake, so what starts can be counted.
const root = path.join(mkdtempSync(path.join(tmpdir(), 'prepare-server-')), 'box')
// #14166 is approved, #14167 is next, and three more wait above it.
const PROJECT = 'ANCR-8725'
const prepared: string[] = []
const run: RunView = { id: 'order-1', kind: 'order', status: 'running', startedAt: '2026-01-01T00:01:00Z', finishedAt: null, sessionId: 's', result: null, events: [] }
let answer: () => Promise<RunView | null> = async () => run
let auto: typeof import('../../server/autopilotRun.ts')

const setProject = (on: boolean, prepare: 'self' | 'never' = 'self') => {
  const at = (name: string) => path.join(root, 'data', name)
  const read = (name: string) => JSON.parse(readFileSync(at(name), 'utf8')) as Record<string, Record<string, unknown>>
  const store = read('autopilot.json')
  writeFileSync(at('autopilot.json'), JSON.stringify({ ...store, projects: { ...store.projects, [PROJECT]: { levels: { ...newLevels(), prepare }, since: null } } }))
  const automation = read('automation.json')
  const before = automation.projects?.[PROJECT] as { settings?: object } | undefined
  writeFileSync(at('automation.json'), JSON.stringify({ ...automation, projects: { ...automation.projects, [PROJECT]: { ...before, settings: { ...before?.settings, auto: on } } } }))
}
const call = (method: string, address: string, body: Record<string, unknown> = {}) => auto.autopilotRoute(method, new URL(address, 'http://x'), async () => body)

beforeAll(async () => {
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
  auto = await import('../../server/autopilotRun.ts')
  const { prepareWith } = await import('../../server/prepareNext.ts')
  prepareWith({
    gates: async () => ({}),
    prepare: async ({ number }, sha) => {
      prepared.push(`#${number}@${sha.slice(0, 4)}`)
      return answer()
    },
  })
}, 60_000)

describe('preparing the next review, on the server', { timeout: 30_000 }, () => {
  it('starts nothing under Pause all', async () => {
    setProject(true)
    await call('POST', '/autopilot/pause', { paused: true })
    await auto.passNow(PROJECT)
    expect(prepared).toEqual([])
    await call('POST', '/autopilot/pause', { paused: false })
  })

  it.each([
    [false, 'self' as const],
    [true, 'never' as const],
  ])('starts nothing with the switch %s and the row on %s', async (on, level) => {
    setProject(on, level)
    await auto.passNow(PROJECT)
    expect(prepared).toEqual([])
  })

  it('looks again when Claude only got its session, and starts once for a commit after that', async () => {
    setProject(true)
    answer = async () => null
    await auto.passNow(PROJECT)
    expect(prepared).toHaveLength(1)
    answer = async () => run
    await auto.passNow(PROJECT)
    expect(prepared).toHaveLength(2)
    await auto.passNow(PROJECT)
    await auto.passNow(PROJECT)
    expect(prepared).toHaveLength(2)
    expect(prepared.every((entry) => entry.startsWith('#14167@'))).toBe(true)
    const events = readFileSync(path.join(root, 'data', 'events.jsonl'), 'utf8')
    expect(events.match(/prepare:anchor-g\/mono#\d+:/g)).toHaveLength(1)
  })
})
