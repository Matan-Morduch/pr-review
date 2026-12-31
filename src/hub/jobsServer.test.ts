import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
const outward = () => readFileSync(path.join(root, 'outward.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>)
const ended = (...ids: string[]) => vi.waitFor(() => expect(jobs().filter((one) => ids.includes(one.id) && one.finishedAt !== null)).toHaveLength(ids.length), { timeout: 15_000, interval: 50 })

let server: typeof import('../../server/jobs.ts')
let autopilot: typeof import('../../server/autopilot.ts')
let automation: typeof import('../../server/automation.ts')
let autopilotRun: typeof import('../../server/autopilotRun.ts')

beforeAll(async () => {
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
  server = await import('../../server/jobs.ts')
  autopilot = await import('../../server/autopilot.ts')
  automation = await import('../../server/automation.ts')
  autopilotRun = await import('../../server/autopilotRun.ts')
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

describe('a feature E2E job', { timeout: 30_000 }, () => {
  const first = () => job({ id: 'first', kind: 'e2e-run', subject: `e2e:${PROJECT}`, by: 'you', state: 'done', finishedAt: new Date().toISOString(), input: { target: 'https://demo.anchor-hq.io', why: 'all PRs reached demo', prs: 'anchor-g/mono#14737', machine: 'dev-vm', branch: 'qa/ancr-5737-returns', dir: '/x' }, result: { plan: 'dev-test-plans/ANCR-5737-returns.md', cases: 3, passed: 3, questions: ['Keep it?'] } })

  it('is never added by the app, whatever asks', async () => {
    await setJobs([])
    for (const kind of ['e2e-run', 'e2e-ship'] as const) expect(await server.addJob(PROJECT, { kind, subject: `e2e:${PROJECT}`, input: { prs: 'anchor-g/mono#14737' } }, 'app')).toBeNull()
    expect(jobs()).toEqual([])
  })

  it('is refused to server code that asks for a job, and taken from your click', async () => {
    await setJobs([])
    await expect(server.requestJob(PROJECT, { kind: 'e2e-run', input: { target: 'https://demo.anchor-hq.io', prs: 'anchor-g/mono#14737' } })).rejects.toThrow(/only from your click/)
    await expect(server.requestJob(PROJECT, { kind: 'e2e-plan', input: { target: 'https://demo.anchor-hq.io', prs: 'anchor-g/mono#14737' } }, true)).rejects.toThrow(/does not know this kind/)
    expect(jobs()).toEqual([])
  })

  it('a run again with your answers goes on from the last run: its target, PRs, machine and branch, never what the page says', async () => {
    await setJobs([first()])
    await automation.setSwitch(PROJECT, false)
    await server.requestJob(PROJECT, { kind: 'e2e-run', input: { from: 'first', answers: '1. Yes', branch: 'qa/evil', machine: 'homebox', prs: 'x/y#1', design: 'https://evil.example' } }, true)
    const run = jobs().find((one) => one.kind === 'e2e-run' && one.id !== 'first')
    expect(run).toMatchObject({ by: 'you', subject: `e2e:${PROJECT}`, input: { from: 'first', answers: '1. Yes', branch: 'qa/ancr-5737-returns', machine: 'dev-vm', prs: 'anchor-g/mono#14737', target: 'https://demo.anchor-hq.io' } })
    expect(run?.input.design).toBeUndefined()
    expect(jobs().find((one) => one.id === 'first')?.seen).toBe(true)
    await ended(run?.id ?? '')
    await server.jobsAtRest()
  })

  it('finishing keeps the draft the run opened, whatever the page says', async () => {
    const prUrl = 'https://github.com/anchor-g/playwright-e2e/pull/77'
    const run = first()
    await setJobs([{ ...run, result: { ...run.result, prUrl } }])
    await server.requestJob(PROJECT, { kind: 'e2e-ship', input: { from: 'first', pr: 'no', ci: 'yes', comment: 'no', prUrl: 'https://github.com/anchor-g/playwright-e2e/pull/1' } }, true)
    const ship = jobs().find((one) => one.kind === 'e2e-ship')
    expect(ship?.input).toMatchObject({ prUrl, pr: 'yes', ci: 'yes' })
    await ended(ship?.id ?? '')
    await server.jobsAtRest()
  })

  it('a finished gate starts nothing by itself: not the jobs tick, not Autopilot', async () => {
    await setJobs([first(), job({ id: 'run', kind: 'e2e-run', subject: `e2e:${PROJECT}`, by: 'you', state: 'done', finishedAt: new Date().toISOString(), input: { from: 'first', answers: '1. Yes' }, result: { passed: 2, bugs: [{ title: 'Wrong', tc: 'TC-1' }], questions: ['Which one?'] } })])
    await automation.setSwitch(PROJECT, true)
    await server.pump(PROJECT)
    await autopilotRun.passNow(PROJECT)
    await server.jobsAtRest()
    expect(jobs().filter((one) => one.kind.startsWith('e2e')).map((one) => one.id)).toEqual(['first', 'run'])
  })
})

describe('a feature E2E job on a made-up machine', { timeout: 60_000 }, () => {
  let e2e: typeof import('../../server/featureE2e.ts')
  beforeAll(async () => {
    e2e = await import('../../server/featureE2e.ts')
  })

  it('finds dev-vm ready without xvfb or a browser, and says what another machine lacks', async () => {
    expect(await e2e.e2eReadiness('dev-vm', true)).toEqual({ ready: true, problems: [], command: '/feature-e2e:feature-e2e', machine: 'dev-vm' })
    expect((await e2e.e2eReadiness('homebox', true)).problems).toEqual(['the qa-feature-e2e plugin is not installed'])
  })

  it('needs gh that can push to playwright-e2e and run its workflows', async () => {
    const fake = path.join(root, 'deploy-fake.json')
    const before = existsSync(fake) ? readFileSync(fake, 'utf8') : null
    writeFileSync(fake, JSON.stringify({ ...JSON.parse(before ?? '{}'), e2eNoPush: true }))
    try {
      expect((await e2e.e2eReadiness('dev-vm', true)).problems).toEqual(['gh cannot push to anchor-g/playwright-e2e or run its workflows'])
    } finally {
      if (before === null) rmSync(fake)
      else writeFileSync(fake, before)
      await e2e.e2eReadiness('dev-vm', true)
    }
  })

  it("without a machine named, takes the project's machine when ready, else the least busy ready one", async () => {
    expect((await e2e.e2eReadiness(undefined, false, 'ANCR-5737')).machine).toBe('dev-vm')
    expect((await e2e.e2eReadiness(undefined, false, 'ANCR-8052')).machine).toBe('dev-vm')
  })

  it('makes the ticket its own worktree once, and writes no .env: nothing runs on the machine', async () => {
    const made = await e2e.prepareE2e('dev-vm', 'ANCR-5737', 'qa/ancr-5737-returns')
    expect(made).toEqual({ dir: path.join(root, 'home', 'dev-vm', 'pr-review-work', 'e2e', 'ANCR-5737'), branch: 'qa/ancr-5737-returns' })
    expect(existsSync(path.join(made.dir, '.env'))).toBe(false)
    expect(execFileSync('git', ['-C', made.dir, 'status', '--porcelain'], { encoding: 'utf8' })).toBe('')
    writeFileSync(path.join(made.dir, 'kept.txt'), 'work of the plan')
    expect(await e2e.prepareE2e('dev-vm', 'ANCR-5737', 'qa/another-name')).toMatchObject({ dir: made.dir, branch: 'qa/ancr-5737-returns' })
    expect(readFileSync(path.join(made.dir, 'kept.txt'), 'utf8')).toBe('work of the plan')
  })

  it('one click plans, writes and runs on dev-vm in that worktree, stops at the results, and nothing goes on by itself', async () => {
    const answers = path.join(root, 'answers.json')
    writeFileSync(answers, JSON.stringify([{ match: 'Gate A is waived', text: 'Run done.\n{"plan": "dev-test-plans/ANCR-5737-returns.md", "suites": [{"name": "Return", "cases": 3, "verified": true}], "cases": 3, "passed": 3, "questions": ["Keep it?"], "prUrl": "https://github.com/anchor-g/playwright-e2e/pull/77", "ciRuns": [{"url": "https://github.com/anchor-g/playwright-e2e/actions/runs/1", "conclusion": "success", "what": "full run 1 of 3"}]}' }, ...JSON.parse(readFileSync(answers, 'utf8'))]))
    await setJobs([])
    await server.requestJob(PROJECT, { kind: 'e2e-run', input: { target: 'https://demo.anchor-hq.io', why: 'all PRs reached demo', prs: 'anchor-g/mono#14737' } }, true)
    await vi.waitFor(() => expect(jobs()[0]?.state).toBe('done'), { timeout: 40_000, interval: 100 })
    await server.jobsAtRest()
    const [run] = jobs()
    expect(JSON.parse(readFileSync(path.join(root, 'data', 'attached-prs.json'), 'utf8')).prs).toMatchObject({ 'anchor-g/playwright-e2e#77': PROJECT })
    expect(run).toMatchObject({ kind: 'e2e-run', by: 'you', machine: 'dev-vm', input: { branch: expect.stringMatching(/^qa\/ancr-5737-/), dir: path.join(root, 'home', 'dev-vm', 'pr-review-work', 'e2e', 'ANCR-5737') }, result: { cases: 3, questions: ['Keep it?'] } })
    const ran = outward().filter((entry) => entry.to === 'claude' && String(entry.prompt).includes('Gate A is waived')).at(-1)
    expect(ran).toMatchObject({ host: 'dev-vm', e2eDir: run.input.dir })
    expect(String(ran?.prompt)).not.toContain('made-up-password')
    expect(String(ran?.prompt)).toMatch(/skip the live explore pass/i)
    expect(String(ran?.args)).toContain('npx playwright')
    expect(jobs().filter((one) => one.kind.startsWith('e2e')).map((one) => `${one.kind} ${one.by} ${one.state}`)).toEqual(['e2e-run you done'])
  })
})

describe('the design of a feature E2E job', { timeout: 60_000 }, () => {
  const ID = 'w-aaaa00005737'
  const itemFile = () => file(`work/${ID}.json`)
  const seedItem = (designReadAt: string | null, design: unknown) => {
    const like = data<Record<string, unknown>>('work/w-aaaa00009301.json')
    writeFileSync(itemFile(), JSON.stringify({ ...like, id: ID, ticket: PROJECT, archived: false, step: null, messages: [], designReadAt, design, updatedAt: new Date().toISOString(), links: [{ url: 'https://claude.ai/artifact/MadeUpPage1', kind: 'canvas', addedAt: '2026-12-01T00:00:00Z', sentAt: null }] }))
  }
  const answer = (entry: Record<string, unknown>) => {
    const answers = path.join(root, 'answers.json')
    writeFileSync(answers, JSON.stringify([entry, ...JSON.parse(readFileSync(answers, 'utf8'))]))
  }
  const runOne = async () => {
    await setJobs([])
    await server.requestJob(PROJECT, { kind: 'e2e-run', input: { target: 'https://demo.anchor-hq.io', why: 'all PRs reached demo', prs: 'anchor-g/mono#14737' } }, true)
    await vi.waitFor(() => expect(jobs()[0]?.state).toBe('done'), { timeout: 40_000, interval: 100 })
    await server.jobsAtRest()
    return String(outward().filter((entry) => entry.to === 'claude' && String(entry.prompt).includes('Gate A is waived')).at(-1)?.prompt)
  }
  const onDevVm = path.join(root, 'home', 'dev-vm', '.pr-review', 'work', ID, 'design')

  it('puts the saved boards on the machine of the run and names them, without a new read', async () => {
    seedItem('2026-12-16T15:15:51Z', [{ name: 'Menu', title: 'Menu', summary: '', file: 'Menu.html' }])
    mkdirSync(file(`work/${ID}/design`), { recursive: true })
    writeFileSync(file(`work/${ID}/design/Menu.html`), '<h1>Menu</h1>')
    writeFileSync(file(`work/${ID}/design/Gone.html`), '<h1>An older board</h1>')
    const prompt = await runOne()
    expect(readFileSync(path.join(onDevVm, 'Menu.html'), 'utf8')).toBe('<h1>Menu</h1>')
    expect(prompt).toContain(`${onDevVm}: Menu.html.`)
    expect(outward().filter((entry) => String(entry.prompt).includes('MadeUpPage1'))).toEqual([])
  })

  it('reads a design nobody read yet before the tests start', async () => {
    const machines = data<{ machines: { id: string; account?: string }[] }>('machines.json')
    writeFileSync(file('machines.json'), JSON.stringify({ ...machines, machines: machines.machines.map((machine) => (machine.id === 'anchor-mac' ? { ...machine, account: 'team' } : machine)) }))
    rmSync(file(`work/${ID}/design`), { recursive: true, force: true })
    seedItem(null, null)
    const read = path.join(root, 'home', 'anchor-mac', '.pr-review', 'work', ID, 'design')
    mkdirSync(read, { recursive: true })
    writeFileSync(path.join(read, 'Fresh.html'), '<h1>Fresh</h1>')
    answer({ match: 'Read these claude.ai links', text: 'I read it.\n{"boards": [{"name": "Fresh", "title": "Fresh", "summary": "", "file": "Fresh.html"}]}' })
    const prompt = await runOne()
    expect(prompt).toContain(`${onDevVm}: Fresh.html.`)
    expect(readFileSync(path.join(onDevVm, 'Fresh.html'), 'utf8')).toBe('<h1>Fresh</h1>')
  })

  it('still runs, and says there is no saved copy, when the design cannot be read', async () => {
    rmSync(file(`work/${ID}/design`), { recursive: true, force: true })
    seedItem(null, null)
    answer({ match: 'Read these claude.ai links', text: 'I could not read it.' })
    expect(await runOne()).toMatch(/the app has no saved copy/i)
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
