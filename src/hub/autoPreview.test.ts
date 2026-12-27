import { describe, expect, it } from 'vitest'
import type { PreReviewFact } from '../factory/inboxTypes'
import { type AutoFacts, autoPreviewCandidates, type FactInput, HOLD_MS, isOldTest, MAX_AUTO_TESTS_A_DAY, nextSeen, previewFactOf, previewTabLabel, type SeenPr } from './autoPreview'
import type { HubPr } from './hub'
import type { PreviewJob, PreviewTest } from './previewTest'

const NOW = Date.parse('2026-12-27T12:00:00.000Z')
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const MINUTE = 60_000
const KEY = 'anchor-g/mono#15416'
const DONE: PreReviewFact = { checks: 'green', review: 'passed' }

const pr = (over: Partial<HubPr> = {}): HubPr => ({ repo: 'anchor-g/mono', number: 15416, title: 'F1', url: '', author: 'me', state: 'open', draft: true, baseRef: 'master', headRef: 'f1', headSha: 'aaa', additions: 1, deletions: 0, mergedAt: null, tickets: ['ANCR-1'], parent: null, status: 'ready', detail: '', behindParent: false, hasSession: true, ...over })
const seen = (over: Partial<SeenPr> = {}): SeenPr => ({ sha: 'aaa', offered: 'yes', settledAt: ago(MINUTE), ...over })
const test = (over: Partial<PreviewTest> = {}): PreviewTest => ({ pr: KEY, repo: 'anchor-g/mono', number: 15416, ticket: 'ANCR-1', prTicket: 'ANCR-1', title: 'F1', url: '', branch: 'f1', mine: true, machine: 'dev-vm', phase: 'testing', checks: [], waitingSince: null, testedSha: 'aaa', runs: ['j1'], added: [], removed: [], notBug: [], fixes: [], startedAt: ago(30 * MINUTE), ...over })
const job = (passed: boolean[], over: Partial<PreviewJob> = {}): PreviewJob => ({ id: 'j1', kind: 'preview-test', state: 'done', createdAt: ago(29 * MINUTE), finishedAt: ago(5 * MINUTE), input: {}, result: { passed: 1, failed: 0, cases: passed.map((ok, at) => ({ id: `TC-00${at + 1}`, title: `case ${at + 1}`, passed: ok, note: '' })), bugs: [] }, ...over })
const running = job([], { state: 'running', result: null, finishedAt: null })

const facts = (over: Partial<AutoFacts> = {}): AutoFacts => ({ viewer: 'me', now: NOW, seen: { [KEY]: seen() }, tested: {}, waits: new Set(), ...over })
const numbers = (prs: HubPr[], over: Partial<AutoFacts> = {}) => autoPreviewCandidates({ ticket: 'ANCR-1', prs }, facts(over)).map(({ subject }) => subject)

describe('which PR is tested by itself', () => {
  it('a ready frontend PR once its checks passed and Claude checked it', () => {
    expect(autoPreviewCandidates({ ticket: 'ANCR-1', prs: [pr()] }, facts())).toEqual([expect.objectContaining({ key: `preview-test:${KEY}:aaa`, action: 'preview-test', doing: { type: 'preview-test', repo: 'anchor-g/mono', number: 15416, sha: 'aaa' } })])
  })
  it.each<[string, Partial<HubPr>, Partial<AutoFacts>]>([
    ['Claude still checks the code', {}, { seen: { [KEY]: seen({ settledAt: null }) } }],
    ['it has no preview', {}, { seen: { [KEY]: seen({ offered: 'no' }) } }],
    ['it was ready before the app did this', {}, { seen: { [KEY]: seen({ old: true }) } }],
    ['the app has not looked at the new commit', { headSha: 'bbb' }, {}],
    ['a teammate wrote it', { author: 'dana' }, {}],
    ['you are reviewing it', { status: 'review' }, {}],
    ['it waits for the one before it', { status: 'waiting' }, {}],
    ['this commit was tested', {}, { tested: { [KEY]: { test: test(), jobs: [job([true])] } } }],
    ['the last try could not start', {}, { waits: new Set([KEY]) }],
    ['another test runs', {}, { tested: { 'anchor-g/mono#1': { test: test({ pr: 'anchor-g/mono#1' }), jobs: [running] } } }],
    ['it had its tests of today', { headSha: 'bbb' }, { seen: { [KEY]: seen({ sha: 'bbb' }) }, tested: { [KEY]: { test: test({ autoRuns: Array.from({ length: MAX_AUTO_TESTS_A_DAY }, () => ago(MINUTE)) }), jobs: [job([true])] } } }],
  ])('not when %s', (_why, over, given) => expect(numbers([pr(over)], given)).toEqual([]))

  it('one at a time, in the order of the project', () => {
    const second = pr({ number: 15417 })
    expect(numbers([pr(), second], { seen: { [KEY]: seen(), 'anchor-g/mono#15417': seen() } })).toEqual(['#15416'])
  })
  it('a new commit before your review is tested again, but a pushed fix has its own retest', () => {
    const given = { seen: { [KEY]: seen({ sha: 'bbb' }) } }
    expect(numbers([pr({ headSha: 'bbb' })], { ...given, tested: { [KEY]: { test: test(), jobs: [job([true])] } } })).toEqual(['#15416'])
    const fix: PreviewJob = { ...job([]), id: 'f1', kind: 'preview-fix', result: { pushed: true, commit: 'bbb' }, finishedAt: ago(MINUTE) }
    expect(numbers([pr({ headSha: 'bbb' })], { ...given, tested: { [KEY]: { test: test({ fixes: [{ case: 'TC-001', job: 'f1', at: ago(MINUTE) }] }), jobs: [job([false]), fix] } } })).toEqual([])
  })
  it('an approved PR is tested once more only when commits came after its test', () => {
    const tested = { [KEY]: { test: test(), jobs: [job([true])] } }
    expect(numbers([pr({ status: 'approved' })], { tested })).toEqual([])
    expect(numbers([pr({ status: 'approved', headSha: 'bbb' })], { tested })).toEqual(['#15416'])
    expect(numbers([pr({ status: 'queued', headSha: 'bbb' })], { tested })).toEqual([])
    expect(numbers([pr({ status: 'approved' })])).toEqual([])
  })
  it('one that waits for a backend PR starts half an hour after that was merged', () => {
    const blocked = { [KEY]: { test: test({ phase: 'blocked', runs: [], checks: [{ name: 'backend', ok: false, text: "Backend not merged: #15390 B1. The preview uses demo's backend." }] }), jobs: [] } }
    const backend = (over: Partial<HubPr>) => pr({ number: 15390, status: 'merged', state: 'merged', ...over })
    expect(numbers([pr(), backend({ state: 'open', status: 'review' })], { tested: blocked })).toEqual([])
    expect(numbers([pr(), backend({ mergedAt: ago(5 * MINUTE) })], { tested: blocked })).toEqual([])
    expect(numbers([pr(), backend({ mergedAt: ago(31 * MINUTE) })], { tested: blocked })).toEqual(['#15416'])
  })
  it('one that another check stopped is not tried again by itself', () => {
    expect(numbers([pr()], { tested: { [KEY]: { test: test({ phase: 'blocked', runs: [], checks: [{ name: 'token', ok: false, text: 'No token' }] }), jobs: [] } } })).toEqual([])
  })
})

describe('a test of an older commit', () => {
  const view = { test: test(), lines: [{ state: 'green' as const }], working: false }
  it('is old once new commits came', () => {
    expect(isOldTest(view, 'aaa')).toBe(false)
    expect(isOldTest(view, 'bbb')).toBe(true)
    expect(isOldTest({ ...view, test: null }, 'bbb')).toBe(false)
  })
  it('is not old while it runs, or while its own fix waits for the retest', () => {
    expect(isOldTest({ ...view, working: true }, 'bbb')).toBe(false)
    expect(isOldTest({ ...view, lines: [{ state: 'yellow' as const }] }, 'bbb')).toBe(false)
  })
})

describe('the name of its tab', () => {
  const view = { test: test(), lines: [{ state: 'green' as const }], working: false, mergeEnabled: true }
  it.each<[string, Partial<typeof view> | { test: null }, string, string]>([
    ['no test yet', { test: null }, 'aaa', 'Preview test'],
    ['all green', {}, 'aaa', 'Preview test · passed'],
    ['a test of an older commit', {}, 'bbb', 'Preview test · older commit'],
    ['it runs', { working: true }, 'aaa', 'Preview test · testing'],
    ['a check stopped it', { test: test({ phase: 'blocked' }), lines: [], mergeEnabled: false }, 'aaa', 'Preview test · did not start'],
    ['a line that could not be tested', { mergeEnabled: false }, 'aaa', 'Preview test'],
  ])('%s', (_what, over, head, wanted) => expect(previewTabLabel({ ...view, ...over }, head)).toBe(wanted))
  it('counts the bugs', () => {
    expect(previewTabLabel({ ...view, lines: [{ state: 'red' }, { state: 'green' }, { state: 'red' }], mergeEnabled: false }, 'aaa')).toBe('Preview test · 2 bugs')
  })
})

describe('what the app knows about a PR', () => {
  const now = { sha: 'aaa', at: ago(0), gate: DONE, kind: 'yes' as const }
  it('counts the wait from when Claude had checked it, and starts over with a new commit', () => {
    const first = nextSeen(undefined, { ...now, gate: { checks: 'running', review: 'running' } })
    expect(first).toEqual({ sha: 'aaa', offered: 'yes', settledAt: null })
    expect(nextSeen(first, { ...now, kind: null })).toEqual({ sha: 'aaa', offered: 'yes', settledAt: ago(0) })
    expect(nextSeen(seen({ old: true }), { ...now, sha: 'bbb' })).toEqual({ sha: 'bbb', offered: 'yes', settledAt: ago(0) })
  })
  it('a preview that is not built yet is looked for again until the checks are over', () => {
    expect(nextSeen(undefined, { ...now, gate: { checks: 'running', review: 'running' }, kind: 'no-preview' }).offered).toBe('later')
    expect(nextSeen(undefined, { ...now, kind: 'no-preview' }).offered).toBe('no')
    expect(nextSeen(undefined, { ...now, kind: null }).offered).toBe('later')
  })
})

describe('what it says about a PR you have not started to review', () => {
  const say = (over: Partial<FactInput> = {}) => previewFactOf({ headSha: 'aaa', gate: DONE, entry: seen(), tested: undefined, byItself: true, now: NOW, ...over })
  const result = (over: Partial<PreviewTest>, jobs: PreviewJob[]) => say({ tested: { test: test(over), jobs } })
  it('holds it back while the test is about to start or runs', () => {
    expect(say()?.state).toBe('running')
    expect(say({ entry: seen({ settledAt: null }), gate: { checks: 'running', review: 'running' } })?.state).toBe('running')
    expect(result({}, [running])?.state).toBe('running')
  })
  it('never holds it back for ever', () => {
    expect(say({ entry: seen({ settledAt: ago(HOLD_MS + MINUTE) }) })?.state).toBe('untested')
    expect(result({ startedAt: ago(HOLD_MS * 2) }, [{ ...running, createdAt: ago(HOLD_MS + MINUTE) }])?.state).toBe('untested')
    expect(say({ entry: seen({ settledAt: ago(HOLD_MS + MINUTE) }), tested: { test: test({ phase: 'waiting', runs: [] }), jobs: [] } })?.state).toBe('untested')
  })
  it('holds nothing back when Autopilot does not test it by itself, or the checks failed, or there is no preview', () => {
    expect(say({ byItself: false })).toBeNull()
    expect(say({ gate: { checks: 'failed', review: 'running' } })).toBeNull()
    expect(say({ gate: undefined })).toBeNull()
    expect(say({ entry: seen({ offered: 'no' }) })).toBeNull()
  })
  it('gives the result', () => {
    expect(result({}, [job([true, true])])).toEqual({ state: 'passed', note: '2 of 2 pass' })
    expect(result({}, [job([true, false, false])])).toEqual({ state: 'bugs', note: '2 bugs' })
    expect(result({ notBug: ['TC-002'] }, [job([true, false])])).toEqual({ state: 'passed', note: '2 of 2 pass' })
  })
  it('a test that could not run says why, and does not hold it back', () => {
    expect(result({ phase: 'blocked', runs: [], checks: [{ name: 'token', ok: false, text: 'No demo Backoffice token on dev-vm. Copy it.' }] }, [])).toEqual({ state: 'untested', note: 'No demo Backoffice token on dev-vm' })
    expect(result({ phase: 'stopped' }, [])).toEqual({ state: 'untested', note: 'you stopped the test' })
    expect(result({}, [{ ...running, state: 'failed', answer: 'demo is down' }])).toEqual({ state: 'untested', note: 'the test could not finish: demo is down' })
  })
  it('says when the test ran on an older commit', () => {
    expect(say({ headSha: 'bbb', byItself: false, tested: { test: test(), jobs: [job([true])] } })).toEqual({ state: 'untested', note: 'the test ran on an older commit' })
  })
})
