import { describe, expect, it } from 'vitest'
import { parsePatch } from '../lib/diff'
import { emptyReview } from '../review/types'
import { parseResolution, parseUpdate, RESOLUTION_ID, stillStopped, stoppedText, withoutUpdate, withResolutionStep, withUpdate } from './stackUpdate'

const answer = (value: unknown) => `Done.\n\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\``
const REPO = 'acme/app'
const AT = '2026-12-13T10:00:00.000Z'
const conflict = { pr: 4, status: 'conflict', note: 'S3 renamed returnInvoice, S4 still calls the old name', files: ['billing/return.go'], excerpt: '<<<<<<<' }

describe('the answer of an update', () => {
  it('a conflict says where, why and who waits', () => {
    const stopped = withUpdate({}, REPO, parseUpdate(answer({ results: [{ pr: 3, status: 'restacked', note: '' }, conflict, { pr: 5, status: 'not-reached', note: '' }] })), AT)
    expect(stopped).toEqual({ 'acme/app#4': { repo: REPO, number: 4, reason: 'Conflict in billing/return.go: S3 renamed returnInvoice, S4 still calls the old name', files: ['billing/return.go'], excerpt: '<<<<<<<', waits: [5], at: AT } })
    expect(stoppedText(stopped['acme/app#4'])).toBe('#4 was not changed: nothing was pushed. #5 waits too. Claude can resolve it in the session of #4, and you review only the resolution, as one step.')
  })
  it('an answer in the old format is still read', () => {
    expect(withUpdate({}, REPO, parseUpdate(answer({ results: [{ pr: 4, status: 'conflict', note: 'return.go does not merge' }] })), AT)['acme/app#4']).toMatchObject({ reason: 'return.go does not merge', files: [], excerpt: '' })
  })
  it.each(['no json at all', answer({ results: 'x' }), answer({ results: [{ pr: 'x', status: 'conflict' }, { pr: 4, status: 'exploded' }] })])('says nothing when it cannot be read', (text) => expect(parseUpdate(text)).toEqual([]))
  it('the next update that works clears it', () => {
    const before = withUpdate({}, REPO, parseUpdate(answer({ results: [conflict] })), AT)
    expect(withUpdate(before, REPO, parseUpdate(answer({ results: [{ pr: 4, status: 'restacked', note: '' }] })), AT)).toEqual({})
    expect(withoutUpdate(before, 'Acme/App', 4)).toEqual({})
  })
  it('so does a branch that was updated by hand, or a closed PR', () => {
    const stored = withUpdate({}, REPO, parseUpdate(answer({ results: [conflict] })), AT)
    const pr = { repo: REPO, number: 4, state: 'open', behindParent: true }
    expect(stillStopped(stored, [pr])).toHaveLength(1)
    expect(stillStopped(stored, [])).toHaveLength(1)
    expect(stillStopped(stored, [{ ...pr, behindParent: false }])).toEqual([])
    expect(stillStopped(stored, [{ ...pr, state: 'merged' }])).toEqual([])
  })
})

describe('what Claude resolved', () => {
  const diffs = new Map([
    ['a.go', parsePatch('@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n+three\n four')],
    ['b.go', parsePatch('@@ -1,1 +1,2 @@\n one\n+new')],
  ])
  const keys = (path: string) => (diffs.get(path)?.lines ?? []).filter((line) => line.kind !== 'ctx').map((line) => line.key)
  const resolution = { resolved: true, summary: 'Kept the new name.', ranges: [{ path: 'a.go', start: 2, end: 3 }] }

  it('is read from the answer', () => {
    expect(parseResolution(answer({ resolved: true, summary: 's', ranges: [{ path: 'a.go', start: 2 }, { start: 1 }] }))).toEqual({ resolved: true, summary: 's', ranges: [{ path: 'a.go', start: 2, end: 2 }] })
    expect(parseResolution('I could not do it')).toBeNull()
  })
  it('is one step to review when you had read the rest', () => {
    const state = withResolutionStep(emptyReview(), resolution, diffs, { 'b.go': new Set(keys('b.go')) }, 'sha')
    expect(state?.cycles[0].sections).toMatchObject([{ id: RESOLUTION_ID, title: 'The conflict Claude resolved', why: 'Kept the new name.' }])
  })
  it('comes before the steps you still had, which lose those lines', () => {
    const before = withResolutionStep(emptyReview(), { ...resolution, ranges: [{ path: 'b.go', start: 2, end: 2 }] }, diffs, {}, 'sha')
    if (!before) throw new Error('no step')
    before.cycles[0].sections = [{ ...before.cycles[0].sections![0], id: 's1', title: 'Old step', keys: { 'a.go': keys('a.go'), 'b.go': keys('b.go') } }]
    const cycle = withResolutionStep(before, resolution, diffs, {}, 'new-sha')?.cycles[0]
    expect(cycle?.headSha).toBe('new-sha')
    expect(cycle?.sections?.map((section) => [section.id, Object.keys(section.keys)])).toEqual([[RESOLUTION_ID, ['a.go']], ['s1', ['b.go']]])
  })
  it('shows what else the update changed as not sorted yet', () => {
    const sections = withResolutionStep(emptyReview(), resolution, diffs, {}, 'sha')?.cycles[0].sections
    expect(sections?.map((section) => section.id)).toEqual([RESOLUTION_ID, 'unsorted'])
  })
  it('leaves no step when there is nothing left to read', () => {
    expect(withResolutionStep(emptyReview(), resolution, diffs, { 'a.go': new Set(keys('a.go')) }, 'sha')).toBeNull()
  })
})
