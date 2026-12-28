import { describe, expect, it } from 'vitest'
import { previewFactOf, previewTabLabel } from './autoPreview'
import { fixProgressOf, retestWaitAfter } from './fixProgress'
import { conflictFixShown, linesOf, type PreviewJob, type PreviewTest, type PrFacts, scoreOf } from './previewTest'

const NOW = Date.parse('2026-12-28T12:00:00.000Z')
const at = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()
const OLD = '5e42dee'.padEnd(40, '0')
const FIXED = 'd43d904'.padEnd(40, '0')
const facts = (over: Partial<PrFacts> = {}): PrFacts => ({ number: 15410, base: 'master', mergeable: 'clean', liveSha: OLD, ...over })

const test = (over: Partial<PreviewTest> = {}): PreviewTest => ({
  pr: 'anchor-g/mono#15410', repo: 'anchor-g/mono', number: 15410, ticket: 'ANCR-1', prTicket: 'ANCR-1', title: 'F3', url: '', branch: 'f3', mine: true, machine: 'homebox', phase: 'testing', checks: [], waitingSince: null,
  testedSha: OLD, runs: ['r1'], added: [], removed: [], notBug: [], fixes: [{ case: 'TC-1', job: 'f1', at: at(50) }], startedAt: at(200), ...over,
})
const report = (passed: boolean) => ({ passed: passed ? 1 : 0, failed: passed ? 0 : 1, cases: [{ id: 'TC-1', title: 'Saving shows the reason', passed, note: 'cut off' }], bugs: [], questions: [] })
const run: PreviewJob = { id: 'r1', kind: 'preview-test', state: 'done', createdAt: at(200), finishedAt: at(150), input: {}, result: report(false) }
const fix = (over: Partial<PreviewJob> = {}): PreviewJob => ({ id: 'f1', kind: 'preview-fix', state: 'done', createdAt: at(50), finishedAt: at(40), input: {}, result: { pushed: true, commit: FIXED }, ...over })
const again = (over: Partial<PreviewJob> = {}): PreviewJob => ({ id: 'r2', kind: 'preview-test', state: 'running', createdAt: at(10), finishedAt: null, input: { only: 'TC-1: Saving shows the reason' }, result: null, ...over })
const progress = (made: PreviewTest, jobs: PreviewJob[]) => fixProgressOf(made, linesOf(made, jobs))
const states = (found: ReturnType<typeof fixProgressOf>) => found?.steps.map((step) => step.state)

const wait = (check: Parameters<typeof retestWaitAfter>[1], before: PreviewTest['retest'] = null, now = NOW) => retestWaitAfter(before, check, now)
const conflict = wait({ state: 'missing', sha: FIXED, pr: facts({ mergeable: 'conflicting' }) })

describe('what the pushed fix waits for', () => {
  it('merge conflicts stop it: GitHub builds no preview then', () => {
    expect(conflict).toMatchObject({ sha: FIXED, stuck: true, check: { conflict: true } })
    expect(conflict.check.text).toContain('merge conflicts with master')
  })
  it('a build that goes on is a wait, a failed one or one that never came is not', () => {
    expect(wait({ state: 'building', sha: FIXED, pr: facts() })).toMatchObject({ stuck: false, since: at(0) })
    expect(wait({ state: 'failed', sha: FIXED, pr: facts() }).stuck).toBe(true)
    const first = wait({ state: 'missing', sha: FIXED, pr: facts() })
    expect(first.stuck).toBe(false)
    expect(wait({ state: 'missing', sha: FIXED, pr: facts() }, first, NOW + 31 * 60_000)).toMatchObject({ stuck: true, since: first.since })
  })
  it('counts again for a new commit, and once the conflicts are gone', () => {
    const later = NOW + 40 * 60_000
    expect(wait({ state: 'missing', sha: 'aaa', pr: facts() }, conflict, later)).toMatchObject({ stuck: false, since: new Date(later).toISOString() })
    expect(wait({ state: 'missing', sha: FIXED, pr: facts() }, conflict, later)).toMatchObject({ stuck: false, since: new Date(later).toISOString() })
  })
  it('keeps the conflict while GitHub works out again if there is one', () => {
    expect(wait({ state: 'missing', sha: FIXED, pr: facts({ mergeable: 'unknown' }) }, conflict, NOW + 60_000)).toBe(conflict)
  })
})

describe('where the fix is', () => {
  it('is nothing before a fix, and when the fix failed: its line says why', () => {
    expect(progress(test({ fixes: [] }), [run])).toBeNull()
    expect(progress(test(), [run, fix({ result: { pushed: false } })])).toBeNull()
  })
  it('Claude fixes, then the preview, then the test', () => {
    const fixing = progress(test(), [run, fix({ state: 'running', finishedAt: null, result: null })])
    expect(fixing).toMatchObject({ title: 'Claude is fixing 1 bug', stage: 'fixing', watch: 'job:f1' })
    expect(states(fixing)).toEqual(['now', 'next', 'next'])
    const building = progress(test({ retest: wait({ state: 'building', sha: FIXED, pr: facts() }) }), [run, fix()])
    expect(building).toMatchObject({ title: 'Fixed. Waiting for the new preview', stage: 'preview' })
    expect(states(building)).toEqual(['done', 'now', 'next'])
    expect(building?.steps[0]).toMatchObject({ at: at(40), text: 'commit d43d904' })
    const testing = progress(test({ runs: ['r1', 'r2'] }), [run, fix(), again()])
    expect(testing).toMatchObject({ title: 'Testing the fix again', stage: 'testing', watch: 'job:r2' })
    expect(states(testing)).toEqual(['done', 'done', 'now'])
  })
  it('says that it is stopped, and why', () => {
    const stopped = progress(test({ retest: conflict }), [run, fix()])
    expect(stopped).toMatchObject({ title: 'Fixed, but not tested again: merge conflicts', stage: 'stuck' })
    expect(states(stopped)).toEqual(['done', 'stuck', 'next'])
  })
  it('moves again while Claude resolves the conflicts, and once it pushed', () => {
    const made = test({ retest: conflict })
    const lines = linesOf(made, [run, fix()])
    const resolving = fixProgressOf(made, lines, { show: 'running', run: 'x' })
    expect(resolving).toMatchObject({ title: 'Fixed. Claude is resolving merge conflicts', stage: 'preview', watch: 'x' })
    expect(states(resolving)).toEqual(['done', 'now', 'next'])
    expect(fixProgressOf(made, lines, { show: 'pushed', run: 'x', note: '' })).toMatchObject({ title: 'Fixed. Waiting for the new preview', stage: 'preview', watch: null })
    expect(fixProgressOf(made, lines, { show: 'failed', run: 'x', note: '' })).toMatchObject({ stage: 'stuck' })
  })
  it('stays to say how it ended', () => {
    const ended = (passed: boolean) => progress(test({ runs: ['r1', 'r2'] }), [run, fix(), again({ state: 'done', finishedAt: at(1), result: report(passed) })])
    expect(ended(true)).toMatchObject({ title: 'Fixed, tested again, and it works', stage: 'passed' })
    expect(states(ended(true))).toEqual(['done', 'done', 'done'])
    expect(ended(false)).toMatchObject({ title: 'Fixed and tested again, but still a bug', stage: 'bug' })
    expect(states(ended(false))).toEqual(['done', 'done', 'stuck'])
  })
  it('a retest that ended without a result says so', () => {
    expect(progress(test({ runs: ['r1', 'r2'] }), [run, fix(), again({ state: 'failed', finishedAt: at(1) })])).toMatchObject({ stage: 'bug', title: 'Fixed, but the new test could not finish' })
  })
  it('with two fixes tells the one that is furthest behind', () => {
    const two = { ...run, result: { ...report(false), cases: [...report(false).cases, { id: 'TC-2', title: 'Other', passed: false, note: '' }] } }
    const both = progress(test({ fixes: [{ case: 'TC-1', job: 'f1', at: at(50) }, { case: 'TC-2', job: 'f2', at: at(49) }] }), [two, fix(), fix({ id: 'f2', state: 'queued', finishedAt: null, result: null })])
    expect(both).toMatchObject({ stage: 'fixing', title: 'Claude is fixing 1 of 2 bugs' })
  })
})

describe('the rest of the app says it too', () => {
  const stopped = test({ retest: conflict })
  const jobs = [run, fix()]
  it('the line', () => {
    expect(linesOf(stopped, jobs)[0].note).toBe('fixed · not tested again: merge conflicts')
    expect(linesOf(test(), jobs)[0].note).toBe('fixed · waiting for the new preview')
  })
  it('the score counts only what is really tested again as retesting', () => {
    expect(scoreOf(linesOf(stopped, jobs))).toBe('0 of 1 pass · 1 fixed, not tested again yet')
    expect(scoreOf(linesOf(test(), [run, fix({ state: 'running', result: null })]))).toBe('0 of 1 pass · 1 being fixed')
    expect(scoreOf(linesOf(test({ runs: ['r1', 'r2'] }), [run, fix(), again()]))).toBe('0 of 1 pass · 1 retesting')
  })
  it('the tab', () => {
    const view = (made: PreviewTest, all: PreviewJob[], working = false) => previewTabLabel({ test: made, lines: linesOf(made, all), working, mergeEnabled: false }, FIXED)
    expect(view(stopped, jobs)).toBe('Preview test · stopped')
    expect(previewTabLabel({ test: stopped, lines: linesOf(stopped, jobs), working: false, mergeEnabled: false, conflictFix: { show: 'running', run: 'x' } }, FIXED)).toBe('Preview test · resolving conflicts')
    expect(view(test(), jobs)).toBe('Preview test · waiting for preview')
    expect(view(test(), [run, fix({ state: 'running', result: null })], true)).toBe('Preview test · fixing')
    expect(view(test({ runs: ['r1', 'r2'] }), [run, fix(), again()], true)).toBe('Preview test · testing')
  })
  it('the Work list: it does not move by itself', () => {
    expect(previewFactOf({ headSha: FIXED, gate: undefined, entry: undefined, tested: { test: stopped, jobs }, byItself: true, now: NOW })).toEqual({ state: 'untested', note: 'fixed, but it has merge conflicts' })
  })
  it('Fix conflicts is offered, also when an older conflict was fixed before', () => {
    expect(conflictFixShown(stopped, false)).toEqual({ show: 'offer' })
    expect(conflictFixShown({ ...stopped, conflictFix: { run: 'x', id: 'y', state: 'pushed', note: '', at: at(300) } }, false)).toEqual({ show: 'offer' })
    expect(conflictFixShown({ ...stopped, conflictFix: { run: 'x', id: 'y', state: 'failed', note: 'why', at: new Date(NOW + 60_000).toISOString() } }, false)).toEqual({ show: 'failed', note: 'why', run: 'x' })
    expect(conflictFixShown(test(), false)).toBeNull()
  })
})
