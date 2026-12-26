import { describe, expect, it } from 'vitest'
import { type HubPr, type HubProject, ownStatus } from '../hub/hub'
import { type Level, newLevels } from './autopilot'
import { planOf } from './autopilotWork'
import { prId } from './ids'
import { prepareCandidates, type PrepareFacts, prepareKey } from './prepareReview'

const REPO = 'acme/app'
const pr = (number: number, over: Partial<HubPr> = {}): HubPr => ({ repo: REPO, number, title: `Part ${number}`, url: '', author: 'me', state: 'open', draft: true, baseRef: 'master', headRef: `b${number}`, headSha: `sha${number}`, additions: 1, deletions: 0, mergedAt: null, tickets: ['AB-1'], parent: null, status: 'ready', detail: '', behindParent: false, hasSession: false, ...over })
const project = (prs: HubPr[]): HubProject => ({ ticket: 'AB-1', title: 'Feature', url: '', tickets: [], prs, teamPrs: [], error: null })
const facts = (over: Partial<PrepareFacts> = {}): PrepareFacts => ({ viewer: 'me', gates: {}, tried: new Set(), isBusy: () => false, running: 0, ...over })
const numbers = (prs: HubPr[], over: Partial<PrepareFacts> = {}) => prepareCandidates(project(prs), facts(over)).map(({ subject }) => subject)

describe('which review is prepared next', () => {
  it('the first of a long stack only', () => {
    const stack = [pr(1), ...Array.from({ length: 19 }, (_, at) => pr(at + 2, { parent: at + 1, status: 'waiting' }))]
    expect(prepareCandidates(project(stack), facts())).toEqual([expect.objectContaining({ key: 'prepare:acme/app#1:sha1', action: 'prepare', subject: '#1', doing: { type: 'prepare', repo: REPO, number: 1, sha: 'sha1' } })])
  })

  it('one in each stack', () => expect(numbers([pr(1), pr(2)])).toEqual(['#1', '#2']))

  it('the next one once its parent is done', () => expect(numbers([pr(1, { status: 'approved' }), pr(2, { parent: 1 }), pr(3, { parent: 2, status: 'waiting' })])).toEqual(['#2']))

  it('never a second one beside one that is prepared, read or being prepared', () => {
    const fan = (first: Partial<HubPr>) => [pr(1, { status: 'approved' }), pr(2, { parent: 1, ...first }), pr(3, { parent: 1 })]
    expect(numbers(fan({}))).toEqual(['#2'])
    expect(numbers(fan({ prepared: true }))).toEqual([])
    expect(numbers(fan({ status: 'review' }))).toEqual([])
    expect(numbers(fan({ status: 'ordering' }))).toEqual([])
    expect(numbers(fan({ status: 'claude' }))).toEqual(['#3'])
  })

  it('the same commit has one try, a new commit another', () => {
    expect(numbers([pr(1)], { tried: new Set([prepareKey(pr(1))]) })).toEqual([])
    expect(numbers([pr(1, { headSha: 'newer' })], { tried: new Set([prepareKey(pr(1))]) })).toEqual(['#1'])
  })

  it('waits for the checks and the pre-review, as the Inbox does', () => {
    const gate = (checks: 'green' | 'running' | 'failed', review: 'passed' | 'running' | 'failed' | 'skipped') => numbers([pr(1)], { gates: { [prId(REPO, 1)]: { checks, review } } })
    expect(gate('running', 'running')).toEqual([])
    expect(gate('green', 'running')).toEqual([])
    expect(gate('failed', 'skipped')).toEqual([])
    expect(gate('green', 'passed')).toEqual(['#1'])
    expect(gate('green', 'skipped')).toEqual(['#1'])
  })

  it('not the PR of somebody else, nor one where Claude works', () => {
    expect(numbers([pr(1, { author: 'dana' })])).toEqual([])
    expect(numbers([pr(1)], { isBusy: () => true })).toEqual([])
  })

  it('at most two at the same time in the whole app', () => {
    expect(numbers([pr(1), pr(2), pr(3)])).toEqual(['#1', '#2'])
    expect(numbers([pr(1), pr(2), pr(3)], { running: 1 })).toEqual(['#1'])
    expect(numbers([pr(1)], { running: 2 })).toEqual([])
  })
})

describe('whether Autopilot starts it', () => {
  const plan = (level: Level, on = true, paused = false) => planOf(prepareCandidates(project([pr(1)]), facts()), { policy: { on, levels: { ...newLevels(), prepare: level } }, paused, today: { runs: 0, cost: 0 }, limits: { runsPerDay: null, budgetPerDay: null } })
  it('by itself from the start, never with the switch off, while paused or on Never', () => {
    expect(newLevels().prepare).toBe('self')
    expect(plan('self').run).toHaveLength(1)
    expect(plan('self', false).skip.map(({ why }) => why)).toEqual(['off'])
    expect(plan('self', true, true).skip.map(({ why }) => why)).toEqual(['paused'])
    expect(plan('never').skip.map(({ why }) => why)).toEqual(['never'])
  })
})

describe('a PR whose review the app prepared', () => {
  const open = { state: 'open' as const, headSha: 'a' }
  const local = { approval: null, cycles: [{ number: 1, sentAt: null, finishedAt: null, comments: 0 }], viewedLines: 0, hasSession: true }
  it('stays ready to review until you do something in it', () => {
    expect(ownStatus(open, { ...local, preparedByApp: true }, null).status).toBe('untouched')
    expect(ownStatus(open, local, null).status).toBe('review')
    expect(ownStatus(open, { ...local, preparedByApp: true, viewedLines: 3 }, null).status).toBe('review')
    expect(ownStatus(open, { ...local, preparedByApp: true, cycles: [{ ...local.cycles[0], comments: 1 }] }, null).status).toBe('review')
    expect(ownStatus(open, { ...local, preparedByApp: true, ordering: true }, null).status).toBe('ordering')
  })
})
