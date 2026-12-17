import { describe, expect, it } from 'vitest'
import type { Job } from '../hub/jobs'
import { type ActionId, type Level, levelsOfToday, newLevels } from './autopilot'
import { candidatesOf, failedChecksOf, featureCheckBusy, planOf, previewText, type ProjectFacts } from './autopilotWork'

const NOW = Date.parse('2026-12-13T12:00:00.000Z')
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString()
let made = 0
const job = (kind: Job['kind'], subject: string, over: Partial<Job> = {}): Job => ({ id: `j${(made += 1)}`, ticket: 'ANCR-1', kind, subject, input: {}, state: 'done', by: 'app', createdAt: at(60), startedAt: at(60), finishedAt: at(50), result: null, answer: '', seen: false, ...over })
const bug = (id: string, over: Partial<ProjectFacts['bugs'][number]> = {}) => ({ id, title: `Title of ${id}`, state: 'Todo', stateType: 'unstarted', prs: [], ...over })
const facts = (over: Partial<ProjectFacts> = {}): ProjectFacts => ({ project: 'ANCR-1', bugs: [], rollouts: [], holds: {}, holdsEnded: {}, fullstack: 'Dana', jobs: [], watching: true, now: NOW, ...over })
const keys = (over: Partial<ProjectFacts>) => candidatesOf(facts(over)).map((candidate) => `${candidate.action} ${candidate.title}`)
const sure = (area: string) => ({ result: { area, sure: true, summary: 'It rounds' } })
const context = (levels: Partial<Record<ActionId, Level>> = {}, over = {}) => ({ policy: { on: true, levels: { ...newLevels(), ...levels } }, paused: false, today: { runs: 0, cost: 0 }, limits: { runsPerDay: 60, budgetPerDay: 40 }, ...over })
const check = (pr: string, fixed: boolean | null, over: Partial<Job> = {}) => job('verify', `#${pr}`, { input: { bugs: 'ANCR-9', pr }, result: { fixed, detail: 'It still rounds up' }, ...over })

describe('candidatesOf', () => {
  it('investigates an open bug nobody looked at yet', () => {
    expect(keys({ bugs: [bug('ANCR-9'), bug('ANCR-8', { prs: [5] }), bug('ANCR-7', { stateType: 'completed', state: 'Done' }), bug('ANCR-6', { state: 'In Progress' })] })).toEqual(['investigate Investigate ANCR-9'])
    expect(keys({ bugs: [bug('ANCR-9')], jobs: [job('investigate', 'ANCR-9', { state: 'running' })] })).toEqual([])
  })

  it('offers the fix or the hand-over after a confident finding, and drops it when someone else did it', () => {
    const found = job('investigate', 'ANCR-9', sure('backend'))
    expect(keys({ bugs: [bug('ANCR-9')], jobs: [found] })).toEqual(['fix Open a draft fix PR for ANCR-9'])
    expect(keys({ bugs: [bug('ANCR-9')], jobs: [job('investigate', 'ANCR-9', sure('frontend'))] })).toEqual(['handover Hand ANCR-9 over to Dana'])
    expect(keys({ bugs: [bug('ANCR-9', { prs: [3] })], jobs: [found] })).toEqual([])
    expect(keys({ bugs: [bug('ANCR-9', { state: 'Ready for QA', stateType: 'started' })], jobs: [found] })).toEqual([])
    expect(keys({ bugs: [bug('ANCR-9')], jobs: [found, job('fix', 'ANCR-9', { state: 'queued', createdAt: at(1) })] })).toEqual([])
    expect(keys({ bugs: [bug('ANCR-9')], jobs: [job('investigate', 'ANCR-9', { result: { area: 'backend', sure: false } })] })).toEqual([])
  })

  it('offers one ticket per sure bug of the newest dev test', () => {
    const bugs = [{ title: 'Blank page', area: 'frontend', sure: true }, { title: 'Wrong sum', area: 'backend', sure: true }, { title: 'Maybe', area: 'backend', sure: false }, { title: 'Not a bug', area: 'backend', sure: true }]
    const report = job('devtest', 'the project', { result: { passed: 1, failed: 3, cases: [], bugs, questions: [] }, dismissed: ['Not a bug'] })
    expect(keys({ jobs: [report] })).toEqual(['ticket Create a ticket: Blank page', 'ticket Create a ticket: Wrong sum'])
  })

  it('goes on after Ticket + fix as a chain, and after a plain backend ticket as a fix', () => {
    const chain = job('ticket', 'Wrong sum', { by: 'you', input: { then: 'fix', area: 'backend' }, result: { id: 'ANCR-9' } })
    expect(keys({ jobs: [chain] })).toEqual(['ticket-fix Open a draft fix PR for ANCR-9'])
    expect(keys({ jobs: [job('ticket', 'Wrong sum', { input: { area: 'backend' }, result: { id: 'ANCR-9' } })] })).toEqual(['fix Open a draft fix PR for ANCR-9'])
  })

  it('checks a fix once it is on demo, or offers the check when the app may not watch', () => {
    const rollout = { number: 14790, state: 'on-demo' as const, bugTickets: ['ANCR-9'], mergeSha: 'abc', nextCheckAt: at(1) }
    expect(keys({ rollouts: [rollout] })).toEqual(['check-demo Check #14790 on demo'])
    expect(keys({ rollouts: [{ ...rollout, state: 'waiting' }] })).toEqual([])
    expect(keys({ rollouts: [{ ...rollout, state: 'waiting' }], watching: false })).toEqual(['check-demo Check #14790 on demo'])
    expect(candidatesOf(facts({ rollouts: [rollout], holds: { 'ANCR-9': 'the frontend' } }))[0].doing).toMatchObject({ request: { input: { hold: 'the frontend' } } })
  })

  it('offers fix again and revert after a failed check', () => {
    expect(keys({ jobs: [check('14790', false)] })).toEqual(['fix Fix again, try 2 of 3', 'fix Revert #14790'])
    expect(keys({ jobs: [check('14790', false), job('fix', 'ANCR-9', { state: 'running', createdAt: at(1) })] })).toEqual([])
    expect(keys({ jobs: [check('14790', null)] })).toEqual([])
  })

  it('still has the comment of a Thursday evening check when work starts again on Sunday', () => {
    const thursday = check('14790', true, { finishedAt: '2026-12-10T16:30:00.000Z', result: { fixed: true, detail: 'Shows 1.234', canMove: [] } })
    expect(keys({ jobs: [thursday], now: Date.parse('2026-12-13T07:01:00.000Z') })).toEqual(['move Comment on ANCR-9: checked on demo'])
    expect(keys({ jobs: [thursday], now: Date.parse('2026-12-16T07:01:00.000Z') })).toEqual([])
  })

  it('moves only what the app may move, then comments', () => {
    const passed = (over: Record<string, unknown>) => check('14790', true, { result: { fixed: true, detail: 'Shows 1.234', canMove: [{ ticket: 'ANCR-9', to: 'Ready for QA' }], ...over } })
    expect(keys({ jobs: [passed({})] })).toEqual(['move Move ANCR-9 to Ready for QA'])
    expect(keys({ jobs: [passed({ canMove: undefined })] })).toEqual([])
    expect(keys({ jobs: [passed({ moved: ['ANCR-9 -> Ready for QA'] })] })).toEqual(['move Comment on ANCR-9: checked on demo'])
    expect(keys({ jobs: [passed({ moved: ['ANCR-9 -> Ready for QA'], commentedOn: ['ANCR-9'] })] })).toEqual([])
  })
})

describe('failedChecksOf', () => {
  it('counts pull requests, and starts again after a pass', () => {
    expect(failedChecksOf('ANCR-9', [check('1', false), check('1', false), check('2', false)])).toBe(2)
    expect(failedChecksOf('ANCR-9', [check('1', false), check('2', true), check('3', false)])).toBe(1)
  })
})

describe('planOf', () => {
  const three = [bug('ANCR-9'), bug('ANCR-8'), bug('ANCR-7')]
  const found = job('investigate', 'ANCR-6', sure('backend'))
  const all = candidatesOf(facts({ bugs: three, jobs: [found] }))

  it('previews what a table would do now', () => {
    expect(previewText(planOf(all, context()))).toBe('starts 3 investigations and proposes 1 fix now')
    expect(previewText(planOf(all, context({ fix: 'self' })))).toBe('starts 3 investigations and 1 fix now')
    expect(previewText(planOf([], context()))).toBe('starts nothing now')
  })

  it('stops at the cap inside one pass', () => {
    const plan = planOf(all, context({}, { today: { runs: 58, cost: 0 } }))
    expect(plan.run).toHaveLength(2)
    expect(plan.skip.map((entry) => entry.why)).toEqual(['cap'])
  })

  it('leaves the follow-ups of old work alone for a project that just got its table', () => {
    const today = { policy: { on: true, levels: levelsOfToday(true) } }
    expect(planOf(all, context({}, { ...today, since: at(10) })).run).toHaveLength(3)
    expect(planOf(all, context({}, { ...today, since: at(55) })).run).toHaveLength(4)
  })

  it('never reverts or tries again by itself, and stops after three tries', () => {
    const self = { policy: { on: true, levels: levelsOfToday(true) } }
    const failed = (count: number) => candidatesOf(facts({ jobs: Array.from({ length: count }, (_, position) => check(String(position + 1), false, { createdAt: at(60 - position), finishedAt: at(59.5 - position) })) })).filter((candidate) => candidate.title.includes(`#${count}`) || candidate.failedChecks !== undefined)
    const again = planOf(failed(1), context({}, self))
    expect(again.run).toEqual([])
    expect(again.propose.map((candidate) => candidate.title)).toEqual(['Fix again, try 2 of 3', 'Revert #1'])
    const stopped = planOf(failed(3), context({}, self))
    expect(stopped.propose.map((candidate) => candidate.title)).toEqual(['Revert #3'])
    expect(stopped.skip.every((entry) => entry.why === 'tries')).toBe(true)
  })
})

describe('the check of the whole feature', () => {
  const done = { at: at(30), prs: 7 }
  const feature = (over: Partial<ProjectFacts> = {}) => candidatesOf(facts({ featureDone: done, ...over })).filter((candidate) => candidate.action === 'feature-check')

  it('starts the same dev test as Run… once every PR is merged and the plan is done', () => {
    expect(feature()).toEqual([expect.objectContaining({ key: `feature-check:ANCR-1:${done.at}`, title: 'Check the whole feature on demo', why: 'all 7 PRs merged', doing: { type: 'job', request: { kind: 'devtest', subject: 'ANCR-1', input: {} } } })])
    expect(feature({ featureDone: null })).toEqual([])
    expect(candidatesOf(facts()).filter((candidate) => candidate.action === 'feature-check')).toEqual([])
  })

  it('runs once per finished stack: any check of the feature after the last merge ends it, also one that failed or that you stopped', () => {
    const devtest = (over: Partial<Job>) => job('devtest', 'ANCR-1', over)
    for (const state of ['queued', 'running', 'failed', 'done'] as const) expect(feature({ jobs: [devtest({ state, createdAt: at(10) })] })).toEqual([])
    expect(feature({ jobs: [devtest({ state: 'failed', stopped: true, createdAt: at(10) })] })).toEqual([])
    expect(feature({ jobs: [devtest({ state: 'failed', stopped: true, action: 'feature-check', by: 'app', createdAt: at(10) })] }), 'one Autopilot started and you stopped').toEqual([])
    expect(feature({ jobs: [devtest({ state: 'running', createdAt: at(90) })] })).toEqual([])
    expect(feature({ jobs: [devtest({ createdAt: at(90) })] })).toHaveLength(1)
    expect(feature({ jobs: [devtest({ subject: 'S1', input: { scope: 'S1' }, createdAt: at(10) })] })).toHaveLength(1)
  })

  it('waits while Autopilot checks another feature on demo', () => {
    expect(feature({ featureCheckElsewhere: true })).toEqual([])
    const theirs = (over: Partial<Job>) => job('devtest', 'ANCR-2', { ticket: 'ANCR-2', action: 'feature-check', state: 'running', ...over })
    expect(featureCheckBusy([theirs({})], 'ANCR-1')).toBe(true)
    expect(featureCheckBusy([theirs({ state: 'queued' })], 'ANCR-1')).toBe(true)
    expect(featureCheckBusy([theirs({ state: 'done' })], 'ANCR-1')).toBe(false)
    expect(featureCheckBusy([theirs({ action: undefined, by: 'you' })], 'ANCR-1')).toBe(false)
    expect(featureCheckBusy([theirs({ ticket: 'ANCR-1' })], 'ANCR-1')).toBe(false)
  })

  it('is a row of the table: a question by default, off with the switch, by itself when set to By itself', () => {
    const found = feature()
    expect(planOf(found, context()).propose).toHaveLength(1)
    expect(planOf(found, context({}, { policy: { on: false, levels: newLevels() } })).skip).toEqual([{ candidate: found[0], why: 'off' }])
    expect(planOf(found, context({ 'feature-check': 'self' })).run).toHaveLength(1)
    expect(previewText(planOf(found, context({ 'feature-check': 'self' })))).toBe('starts 1 check of the whole feature now')
  })
})
