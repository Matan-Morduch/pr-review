import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ACTIONS } from '../factory/autopilot'
import { actionOfJob, candidatesOf, type ProjectFacts } from '../factory/autopilotWork'
import { E2E_KINDS, e2eBugTicket, e2eFixRequest, isE2eKind, parseE2eRun } from './featureE2e'
import { askSteps, DAILY, followUps, type Job, JOB_TITLE, type JobKind, type JobRequest, laterSteps, rolloutRetries } from './jobs'

// Feature E2E must never start without Matan pressing it: no Autopilot row, no candidate, no follow-up, no schedule, no hand-off.
const NOW = Date.parse('2026-12-20T12:00:00.000Z')
const at = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()
const T = 'ANCR-2713'
let made = 0
const job = (kind: JobKind, over: Partial<Job> = {}): Job => ({ id: `g${(made += 1)}`, ticket: T, kind, subject: T, input: {}, state: 'done', by: 'you', createdAt: at(90), startedAt: at(90), finishedAt: at(80), result: {}, answer: '', seen: false, ...over })

const GREEN = { passed: 14, failed: 0, cases: [{ id: 'TC-1', title: 'x', passed: true }], bugs: [], questions: ['Is it on every page?'] }
const PLAN = { plan: 'dev-test-plans/ANCR-2713-x.md', suites: [{ name: 'A', cases: 3 }], cases: 3, questions: ['Keep the notes?'], testids: [{ element: 'pill', pr: 'anchor-g/mono#1', tcs: ['TC-2'] }] }
const RUN = { passed: 2, productBugs: 1, cases: [], bugs: [{ tc: 'TC-2', title: 'Wrong email', steps: [] }], questions: ['Which email wins?'] }
const SHIP = { branch: 'qa/ancr-2713-x', prUrl: 'https://github.com/anchor-g/playwright-e2e/pull/77', lane: '.github/workflows/x.yml' }

// Every kind, finished in every way that has ever led somewhere: a green dev test, a sure finding, a filed ticket, a failed check, and the suite at each gate.
const RESULTS: Record<string, Record<string, unknown>> = {
  devtest: GREEN,
  investigate: { area: 'backend', sure: true, summary: 'x' },
  verify: { fixed: false, detail: 'still there' },
  ticket: { id: 'ANCR-9001', url: 'https://linear.app/x' },
  ask: { sent: [{ question: 'q', link: 'https://slack.com/x' }] },
  'e2e-run': { ...PLAN, ...RUN },
  'e2e-ship': SHIP,
}
const everyJob = (): Job[] =>
  (Object.keys(JOB_TITLE) as JobKind[]).flatMap((kind) => [
    job(kind, { subject: isE2eKind(kind) ? `e2e:${T}` : kind === 'devtest' ? T : 'ANCR-9', input: kind === 'verify' ? { bugs: 'ANCR-9', pr: '5' } : kind === 'ticket' ? { area: 'backend' } : {}, result: RESULTS[kind] ?? { done: true } }),
    job(kind, { state: 'failed', result: null }),
  ])

const facts = (over: Partial<ProjectFacts> = {}): ProjectFacts => ({
  project: T,
  bugs: [{ id: 'ANCR-9', title: 'A bug', state: 'Todo', stateType: 'unstarted', prs: [] }],
  rollouts: [{ number: 5, state: 'on-demo', bugTickets: ['ANCR-9'], mergeSha: 'abc', nextCheckAt: at(0) }],
  holds: {},
  holdsEnded: {},
  fullstack: 'Dana',
  jobs: everyJob(),
  watching: true,
  now: NOW,
  featureDone: { at: at(200), prs: 3 },
  ...over,
})

const noE2e = (requests: readonly Pick<JobRequest, 'kind'>[]) => expect(requests.map((request) => request.kind).filter(isE2eKind)).toEqual([])

describe('nothing automatic starts a feature E2E job', () => {
  it('Autopilot has no row for it and maps no job to one', () => {
    expect(ACTIONS.filter((row) => /e2e|suite/i.test(`${row.id} ${row.name}`))).toEqual([])
    for (const kind of E2E_KINDS) expect(actionOfJob(kind)).toBeNull()
  })

  it('Autopilot never proposes or starts one, whatever finished before', () => {
    for (const over of [{}, { featureDone: null }, { watching: false }, { jobs: everyJob().map((one) => ({ ...one, by: 'app' as const })) }]) {
      const doing = candidatesOf(facts(over)).flatMap((candidate) => (candidate.doing.type === 'job' ? [candidate.doing.request] : []))
      expect(doing.length).toBeGreaterThan(0)
      noE2e(doing)
    }
  })

  it('no follow-up of any finished job is one, with Autopilot on or off', () => {
    for (const settings of [{ auto: true, fullstack: 'Dana', slackChannel: '#feature', readChannels: ['#feature'] }, { auto: false, fullstack: null, slackChannel: null, readChannels: [] }]) {
      for (const finished of everyJob()) {
        noE2e(followUps(finished, settings))
        noE2e(askSteps(finished, settings))
        noE2e(laterSteps(finished))
      }
    }
  })

  it('a finished gate never moves on to the next job by itself', () => {
    for (const kind of E2E_KINDS) for (const settings of [{ auto: true, fullstack: 'Dana', slackChannel: '#feature', readChannels: ['#feature'] }]) expect(followUps(job(kind, { result: RESULTS[kind] }), settings)).toEqual([])
  })

  it('Fix it on a bug of the run goes on to a fix of its ticket, never to a feature E2E job', () => {
    const [bug] = parseE2eRun(RUN)?.bugs ?? []
    const filed = job('ticket', { ...e2eBugTicket(bug, 'g-run', 'fix'), result: { id: 'ANCR-9001', url: 'https://linear.app/x' } })
    for (const settings of [{ auto: true, fullstack: 'Dana', slackChannel: '#feature', readChannels: ['#feature'] }, { auto: false, fullstack: null, slackChannel: null, readChannels: [] }]) expect(followUps(filed, settings)).toEqual([e2eFixRequest('ANCR-9001', bug)])
    const doing = candidatesOf(facts({ jobs: [filed] })).flatMap((candidate) => (candidate.doing.type === 'job' ? [candidate.doing.request] : []))
    expect(doing).toContainEqual(e2eFixRequest('ANCR-9001', bug))
    noE2e(doing)
  })

  it('no schedule and no rollout retry is one', () => {
    noE2e(DAILY)
    noE2e(rolloutRetries(everyJob(), NOW + 24 * 60 * 60_000))
  })

  // A new way to start one has to be added to this list on purpose, and then it must be a click.
  it('only the job list, its page and its own modules name the kinds', () => {
    const root = path.resolve(import.meta.dirname, '../..')
    const files = (folder: string): string[] =>
      readdirSync(folder).flatMap((name) => {
        const full = path.join(folder, name)
        return statSync(full).isDirectory() ? files(full) : /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : []
      })
    const naming = [...files(path.join(root, 'src')), ...files(path.join(root, 'server'))]
      .filter((file) => /'e2e-(plan|run|ship)'/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(root, file))
      .sort()
    expect(naming).toEqual(['server/featureE2e.ts', 'server/jobs.ts', 'src/factory/item/FeatureE2e.tsx', 'src/factory/savedWords.ts', 'src/hub/agentSteps.ts', 'src/hub/featureE2e.ts', 'src/hub/jobs.ts', 'src/lib/runPolicy.ts'].sort())
  })
})
