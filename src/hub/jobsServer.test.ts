import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import type { World } from '../../server/sandbox/world.ts'
import { candidatesOf } from '../factory/autopilotWork'
import { newLevels } from '../factory/autopilot'
import type { AppEvent } from '../factory/events'
import type { Job } from './jobs'
import { keptJobs } from './keptJobs'

// The seeded sandbox with the real server modules: ssh, Claude, GitHub and Linear are fakes.
const root = path.join(mkdtempSync(path.join(tmpdir(), 'jobs-')), 'box')
const PROJECT = 'ANCR-5737'
const file = (name: string) => path.join(root, 'data', name)
const data = <T>(name: string): T => JSON.parse(readFileSync(file(name), 'utf8')) as T
const jobs = () => data<{ jobs: Job[] }>('jobs.json').jobs
const job = (over: Partial<Job>): Job => ({ id: 'j', ticket: PROJECT, kind: 'investigate', subject: 'ANCR-1', input: { bug: 'ANCR-1' }, state: 'queued', by: 'app', createdAt: new Date().toISOString(), startedAt: null, finishedAt: null, result: null, answer: null, seen: false, ...over })
const setJobs = async (list: Job[]) => {
  await server.jobsAtRest()
  writeFileSync(file('jobs.json'), JSON.stringify({ jobs: list, daily: {}, sessions: {} }))
}
const started = (id: string) =>
  readFileSync(file('events.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as AppEvent)
    .filter((event) => event.type === 'run.started' && event.data?.key === `job:${id}`).length
const ended = (...ids: string[]) => vi.waitFor(() => expect(jobs().filter((one) => ids.includes(one.id) && one.finishedAt !== null)).toHaveLength(ids.length), { timeout: 15_000, interval: 50 })

let server: typeof import('../../server/jobs.ts')
let autopilot: typeof import('../../server/autopilot.ts')
let automation: typeof import('../../server/automation.ts')

beforeAll(async () => {
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
  server = await import('../../server/jobs.ts')
  autopilot = await import('../../server/autopilot.ts')
  automation = await import('../../server/automation.ts')
}, 60_000)

beforeEach(async () => {
  await automation.setSwitch(PROJECT, true)
  await autopilot.changeAutopilot((store) => ({ ...store, paused: null, projects: { ...store.projects, [PROJECT]: { levels: newLevels(), since: null } } }))
})

describe('starting the jobs that wait', { timeout: 30_000 }, () => {
  it('starts each one once when two places look at the same moment', async () => {
    await setJobs([job({ id: 'one', subject: 'ANCR-1' }), job({ id: 'two', subject: 'ANCR-2' })])
    await Promise.all([server.pump(PROJECT), server.pump(PROJECT)])
    await ended('one', 'two')
    expect([started('one'), started('two')]).toEqual([1, 1])
  })

  it('does not start one you stopped while it was being prepared', async () => {
    await setJobs([job({ id: 'stopped' })])
    const pumping = server.pump(PROJECT)
    await vi.waitFor(() => expect(jobs()[0].state).toBe('running'), { interval: 1 })
    await server.stopJob(PROJECT, { id: 'stopped' })
    await pumping
    await ended('stopped')
    expect(started('stopped')).toBe(0)
    expect(jobs()[0].stopped).toBe(true)
  })

  it('leaves what Autopilot queued out once you switch it off or set the action to Never', async () => {
    await automation.setSwitch(PROJECT, false)
    await setJobs([job({ id: 'off', action: 'investigate' }), job({ id: 'mine', subject: 'ANCR-2', by: 'you' })])
    await server.pump(PROJECT)
    await ended('mine')
    expect(jobs().map((one) => one.id)).toEqual(['mine'])
    await automation.setSwitch(PROJECT, true)
    await autopilot.changeAutopilot((store) => ({ ...store, projects: { ...store.projects, [PROJECT]: { levels: { ...newLevels(), investigate: 'never' }, since: null } } }))
    await setJobs([job({ id: 'never', action: 'investigate' })])
    await server.pump(PROJECT)
    expect(jobs()).toEqual([])
    expect(started('off') + started('never')).toBe(0)
  })

  it('your click starts the job that Autopilot has waiting, also while it is paused', async () => {
    await autopilot.changeAutopilot((store) => ({ ...store, paused: new Date().toISOString() }))
    await setJobs([job({ id: 'waits' })])
    await server.pump(PROJECT)
    expect(jobs()[0].state).toBe('queued')
    await server.requestJob(PROJECT, { kind: 'investigate', subject: 'ANCR-1', input: { bug: 'ANCR-1' } })
    await ended('waits')
    expect(jobs()).toMatchObject([{ id: 'waits', by: 'you' }])
  })

  it('sends one message to a finished job when it is sent from two tabs', async () => {
    await setJobs([job({ id: 'talk', state: 'done', finishedAt: new Date().toISOString(), sessionId: '00000000-0000-4000-8000-000000000001', cwd: '/tmp' })])
    const sent = await Promise.allSettled([server.messageAgent({ id: 'talk', text: 'again' }), server.messageAgent({ id: 'talk', text: 'again' })])
    expect(sent.map((one) => one.status).sort()).toEqual(['fulfilled', 'rejected'])
    await vi.waitFor(() => expect(jobs()[0].state).not.toBe('running'), { timeout: 15_000 })
    expect(started('talk')).toBe(1)
  })
})

describe('a check on demo', { timeout: 30_000 }, () => {
  it('still leads to the move when somebody else changed the ticket meanwhile', async () => {
    const worldFile = path.join(root, 'world.json')
    const change = (apply: (world: World) => void) => {
      const world = JSON.parse(readFileSync(worldFile, 'utf8')) as World
      apply(world)
      writeFileSync(worldFile, JSON.stringify(world))
    }
    const bug = (world: World) => world.tickets.find((ticket) => ticket.id === 'ANCR-9112') as World['tickets'][number]
    change((world) => {
      for (const pr of world.prs) if (pr.number === 14790) Object.assign(pr, { state: 'MERGED', mergedAt: new Date().toISOString() })
      bug(world).state = 'Todo'
    })
    await setJobs([job({ id: 'check', kind: 'verify', subject: '#14790', input: { bugs: 'ANCR-9112', pr: '14790' } })])
    await server.pump(PROJECT)
    change((world) => void (bug(world).state = 'In Progress'))
    await vi.waitFor(() => expect(jobs()[0].result?.canMove).toEqual([{ ticket: 'ANCR-9112', to: 'Ready for QA' }]), { timeout: 15_000 })
    expect(jobs()[0].result?.moved).toBeUndefined()
  })
})

describe('the jobs that are kept', () => {
  it('an old check on demo is not done again when many jobs came after it', () => {
    const check = job({ id: 'check', kind: 'verify', subject: '#7', state: 'done', input: { bugs: 'ANCR-1', pr: '7' }, finishedAt: '2026-12-01T00:00:00Z', result: { fixed: true }, answer: 'x'.repeat(9000) })
    const scans = Array.from({ length: 5 }, (_, at) => job({ id: `scan${at}`, kind: 'improvements', subject: PROJECT, state: 'done' }))
    const kept = keptJobs([job({ id: 'oldscan', kind: 'improvements', state: 'done' }), check, ...scans], 5)
    expect(kept.map((one) => one.id)).toEqual(['check', 'scan0', 'scan1', 'scan2', 'scan3', 'scan4'])
    expect(kept[0].answer).toHaveLength(2000)
    const facts = { project: PROJECT, bugs: [], rollouts: [{ number: 7, state: 'on-demo' as const, bugTickets: ['ANCR-1'], mergeSha: 'a', nextCheckAt: '' }], holds: {}, holdsEnded: {}, fullstack: null, watching: true, now: Date.now() }
    expect(candidatesOf({ ...facts, jobs: scans }).map((one) => one.key)).toEqual(['check:#7'])
    expect(candidatesOf({ ...facts, jobs: kept }).filter((one) => one.action === 'check-demo')).toEqual([])
  })

  it('keeps only the last of the same kind, and everything that has not finished', () => {
    const list = [job({ id: 'a', state: 'done' }), job({ id: 'b', state: 'done' }), job({ id: 'c', kind: 'chat', subject: 'x' }), job({ id: 'd', kind: 'chat', subject: 'y', state: 'done' })]
    expect(keptJobs(list, 1).map((one) => one.id)).toEqual(['b', 'c', 'd'])
  })
})
