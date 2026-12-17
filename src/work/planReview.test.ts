import { describe, expect, it } from 'vitest'
import { approvePlan, askPart, filePrintsOf, hashText, markPart, openReview, planBlock, planReview, refreshedPrints, REVIEW_PARTS, reviewLine, seenRows } from './planReview'
import type { Slice, WorkItem } from './work'

const AT = '2026-12-16T10:00:00.000Z'
const later = (minutes: number) => new Date(Date.parse(AT) + minutes * 60_000).toISOString()
const slice = (id: string, dependsOn: string[] = []): Slice => ({ id, title: `Slice ${id}`, lane: 'go', dependsOn, tasks: 2, summary: '' })
const files = { spec: '# Spec', plan: '# Plan', tasks: '- [ ] T1', split: 'S1, S2' }
const base = { kind: 'ticket', slices: [slice('S1'), slice('S2', ['S1'])], launch: null, design: [{ name: 'list', title: 'List', summary: '', file: 'list.html' }], planReview: null, planPrints: filePrintsOf(files, AT) } as unknown as WorkItem
const item = (over: Partial<WorkItem> = {}): WorkItem => ({ ...base, ...over })
const allGood = (from: WorkItem) => REVIEW_PARTS.reduce((current, part, at) => markPart(current, part, later(at + 1)), from)
const LAUNCH = { mode: 'herdr' as const, parallel: 2, started: ['S1'], at: AT }

describe('a fingerprint', () => {
  it('is the same for the same text and differs for another', () => {
    expect(hashText('# Plan')).toBe(hashText('# Plan'))
    expect(hashText('# Plan')).not.toBe(hashText('# Plan.'))
  })
})

describe('the review step before the build', () => {
  it('is nothing without slices, or for anything but a feature', () => {
    expect(planReview(item({ slices: [] })).state).toBe('none')
    expect(planReview(item({ kind: 'task' })).state).toBe('none')
  })
  it('starts with four parts to read', () => {
    expect(planReview(item())).toMatchObject({ state: 'reviewing', reviewed: 0, parts: { spec: 'unread', design: 'unread', tasks: 'unread', split: 'unread' } })
  })
  it('counts each part you marked as looking good', () => {
    const review = planReview(markPart(markPart(item(), 'spec', later(1)), 'design', later(2)))
    expect(review).toMatchObject({ reviewed: 2, parts: { spec: 'good', design: 'good', tasks: 'unread' } })
    expect(reviewLine(review)).toBe('2 of 4 reviewed')
  })
  it('is approved only after every part looks good and you approve', () => {
    const good = allGood(item())
    expect(planReview(good).state).toBe('reviewing')
    expect(() => approvePlan(markPart(item(), 'spec', later(1)), later(5))).toThrow('Mark every part first: 1 of 4 reviewed')
    expect(planReview(approvePlan(good, later(9)))).toMatchObject({ state: 'approved', approvedAt: later(9) })
  })
})

describe('a part that changes after you looked', () => {
  it('loses its mark and the approval when its file changes', () => {
    const approved = approvePlan(allGood(item()), later(9))
    const moved = refreshedPrints(approved, { ...files, tasks: '- [ ] T1\n- [ ] T2' }, later(20))
    const review = planReview(moved)
    expect(review).toMatchObject({ state: 'reviewing', reviewed: 3, parts: { tasks: 'changed' } })
    expect(reviewLine(review)).toBe('3 of 4 reviewed · Tasks changed since you looked')
  })
  it('counts plan.md as part of the tasks', () => {
    expect(planReview(refreshedPrints(allGood(item()), { ...files, plan: '# Plan v2' }, later(20))).parts.tasks).toBe('changed')
  })
  it('sees slices split again as a change of the work split', () => {
    expect(planReview({ ...allGood(item()), slices: [slice('S1')] }).parts.split).toBe('changed')
  })
  it('sees the design read again as a change of the design', () => {
    expect(planReview({ ...allGood(item()), design: [] }).parts.design).toBe('changed')
  })
  it('does not count a part as changed while its file was never read', () => {
    const marked = markPart(item({ planPrints: null }), 'design', later(1))
    expect(planReview(marked).parts).toMatchObject({ design: 'good', spec: 'unread' })
  })
})

describe('asking for changes to a part', () => {
  it('drops its mark and waits for the lead to change it', () => {
    const asked = askPart(allGood(item()), 'spec', 'Admins only', later(10))
    expect(planReview(asked)).toMatchObject({ reviewed: 3, parts: { spec: 'asked' } })
  })
  it('says the part changed once the lead edited it, until you mark it again', () => {
    const asked = askPart(item(), 'spec', 'Admins only', later(10))
    const edited = refreshedPrints(asked, { ...files, spec: '# Spec, admins only' }, later(15))
    expect(planReview(edited).parts.spec).toBe('changed')
    expect(planReview(markPart(edited, 'spec', later(16))).parts.spec).toBe('good')
  })
  it('remembers the rows you saw last, at the mark or when you sent comments', () => {
    const marked = markPart(item(), 'spec', later(1), ['a'])
    expect(seenRows(marked.planReview, 'spec')).toEqual(['a'])
    expect(seenRows(askPart(marked, 'spec', '2 comments', later(2), ['b']).planReview, 'spec')).toEqual(['b'])
    expect(seenRows(null, 'spec')).toBeUndefined()
  })
  it('keeps the rows you saw with the mark', () => {
    expect(markPart(item(), 'spec', later(1), ['a', 'b']).planReview?.marks.spec?.rows).toEqual(['a', 'b'])
  })
})

describe('what holds the build back', () => {
  it('waits for the review and then for the approval', () => {
    expect(planBlock(item())).toBe('Review the plan first (0 of 4 reviewed): the build waits until you approve it.')
    expect(planBlock(allGood(item()))).toBe('Approve the plan first: every part looks good, but the build waits for your approval.')
    expect(planBlock(approvePlan(allGood(item()), later(9)))).toBeNull()
  })
  it('lets a build that started before reviews go on, until you open a review of it', () => {
    const launched = item({ launch: LAUNCH })
    expect(planReview(launched).state).toBe('launched')
    expect(planBlock(launched)).toBeNull()
    const opened = openReview(launched, later(1))
    expect(planReview(opened).state).toBe('reviewing')
    expect(planBlock(opened)).not.toBeNull()
    const approved = approvePlan(allGood(opened), later(9))
    expect(planBlock(approved)).toBeNull()
    expect(planBlock(refreshedPrints(approved, { ...files, tasks: '- [x] T1' }, later(30)))).toBeNull()
  })
  it('is over once a build started with an approval, whatever the lead edits as it builds', () => {
    const started = { ...approvePlan(allGood(item()), later(9)), launch: LAUNCH }
    expect(planReview(refreshedPrints(started, { ...files, tasks: '- [x] T1' }, later(30))).state).toBe('launched')
  })
})
