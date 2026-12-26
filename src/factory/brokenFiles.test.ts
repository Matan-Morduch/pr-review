import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import type { Job } from '../hub/jobs'

// The seeded sandbox with the real server modules, with one data file broken at a time.
const root = path.join(mkdtempSync(path.join(tmpdir(), 'broken-')), 'box')
const PROJECT = 'ANCR-5737'
const HALF = '{"half": [1, 2'
const file = (name: string) => path.join(root, 'data', name)
const text = (name: string) => readFileSync(file(name), 'utf8')
let mend: (() => void)[] = []
const breakFile = (name: string) => {
  const before = (() => {
    try {
      return text(name)
    } catch {
      return null
    }
  })()
  writeFileSync(file(name), HALF)
  mend.push(() => (before === null ? rmSync(file(name)) : writeFileSync(file(name), before)))
}

let inbox: typeof import('../../server/inbox.ts')
let hub: typeof import('../../server/hub.ts')
let store: typeof import('../../server/store.ts')
let timers: typeof import('../../server/timers.ts')
let work: typeof import('../../server/work.ts')

const rows = async () => {
  vi.setSystemTime(Date.now() + 1600)
  const view = await inbox.loadInbox()
  return [...view.blocked, ...view.fresh]
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true })
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
  inbox = await import('../../server/inbox.ts')
  hub = await import('../../server/hub.ts')
  store = await import('../../server/store.ts')
  timers = await import('../../server/timers.ts')
  work = await import('../../server/work.ts')
  await import('../../server/automation.ts')
  await inbox.loadInbox()
}, 60_000)
afterAll(() => void vi.useRealTimers())
afterEach(() => {
  mend.forEach((undo) => undo())
  mend = []
})

describe('a data file that is broken', { timeout: 60_000 }, () => {
  it.each(['proposals.json', 'automation.json', 'autopilot.json', 'jobs.json', 'merge-queue.json', 'waits.json', 'reopened.json', 'updates-stopped.json', 'pre-review.json', 'machines.json', 'inbox.json', 'projects.json', 'anchor-g__mono__14737.review.json'])('%s becomes one row, and the others stay', async (name) => {
    breakFile(name)
    // The hub keeps its last answer for a minute.
    if (name === 'projects.json') await hub.loadHub(true).catch(() => undefined)
    const found = await rows()
    expect(found.filter((row) => row.key === `source:data/${name}`)).toHaveLength(1)
    expect(found.length).toBeGreaterThan(1)
    expect(text(name)).toBe(HALF)
  })

  it('says it again as soon as it is repaired', async () => {
    breakFile('proposals.json')
    expect((await rows()).some((row) => row.key === 'source:data/proposals.json')).toBe(true)
    mend.forEach((undo) => undo())
    mend = []
    expect((await rows()).some((row) => row.key === 'source:data/proposals.json')).toBe(false)
  })

  it('is never written over', async () => {
    breakFile('waits.json')
    await expect(store.readJson(file('waits.json'))).rejects.toThrow('data/waits.json could not be read')
    await expect(store.writeJson(file('waits.json'), { waits: [] })).rejects.toThrow('kept as it is')
    expect(text('waits.json')).toBe(HALF)
  })

  it('does not stop the jobs: what waits still starts, and the timer says what is wrong', async () => {
    breakFile('proposals.json')
    const stored = JSON.parse(text('jobs.json')) as { jobs: Job[] }
    const mine: Job = { id: 'mine', ticket: PROJECT, kind: 'done-report', subject: PROJECT, input: {}, state: 'queued', by: 'you', createdAt: new Date().toISOString(), startedAt: null, finishedAt: null, result: null, answer: null, seen: false }
    writeFileSync(file('jobs.json'), JSON.stringify({ ...stored, jobs: [...stored.jobs, mine] }))
    await timers.runTimerOnce('jobs')
    expect((JSON.parse(text('jobs.json')) as { jobs: Job[] }).jobs.find((job) => job.id === 'mine')?.state).not.toBe('queued')
    expect(timers.timerStates().find((timer) => timer.name === 'jobs')?.error).toContain('data/proposals.json')
  })
})

it('reads the alert channels once an hour, also when the reading fails', { timeout: 30_000 }, async () => {
  writeFileSync(file('alert-channels.json'), JSON.stringify({ alerts: ['#production'], escalations: [] }))
  writeFileSync(file('work-alerts.json'), JSON.stringify({ alerts: [], loadedAt: null, error: null }))
  writeFileSync(path.join(root, 'answers.json'), JSON.stringify([{ match: '', text: 'I could not read Slack' }]))
  await work.readAlertsHourly()
  await vi.waitFor(() => expect((JSON.parse(text('work-alerts.json')) as { error: string | null }).error).not.toBeNull(), { timeout: 15_000 })
  const { currentRun } = await import('../../server/claude.ts')
  const first = currentRun('work-alerts')?.id
  expect(first).toBeDefined()
  await work.readAlertsHourly()
  expect(currentRun('work-alerts')?.id).toBe(first)
})
