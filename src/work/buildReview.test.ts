import { describe, expect, it } from 'vitest'
import type { BuildPr } from './buildProgress'
import { isHerdrBuild, prMarks, reviewableBuild, slicesWithoutPr } from './buildReview'
import { emptyWork, type Slice, type WorkItem } from './work'

const slice = (id: string): Slice => ({ id, title: id, lane: 'go', dependsOn: [], tasks: 1, summary: '' })
const pr = (number: number, headRef: string): BuildPr => ({ number, title: 'x', url: '', headRef, draft: true, state: 'open', status: '' })
const build = (change: Partial<WorkItem> = {}): WorkItem => ({ ...emptyWork('w-abc123', 'ticket', 'dev-vm', '2026-12-05T10:00:00Z'), ticket: 'SHOP-1', stage: 'build', slices: [slice('S1'), slice('S2')], launch: { mode: 'herdr', parallel: 2, started: ['S1', 'S2'], at: '2026-12-05T10:00:00Z' }, ...change })

describe('a build in herdr sessions', () => {
  it('stays in Build while a slice has no pull request', () => {
    const item = build()
    const prs = [pr(7, 'shop-1-s1')]
    expect(slicesWithoutPr(item, prs)).toEqual(['S2'])
    const next = reviewableBuild(item, prMarks(item, prs))
    expect(next.stage).toBe('build')
    expect(next.buildMarks?.S1).toMatchObject({ state: 'done', pr: 7 })
  })

  it('reaches Review when every slice has one, also when they were found at different times', () => {
    const item = build({ buildMarks: { S1: { state: 'done', pr: 7, note: '' } } })
    expect(slicesWithoutPr(item, [])).toEqual(['S2'])
    expect(reviewableBuild(item, prMarks(item, [pr(8, 'shop-1-s2')])).stage).toBe('review')
  })

  it('moves once: opening Build again by hand stays in Build', () => {
    const item = build()
    const moved = reviewableBuild(item, prMarks(item, [pr(7, 'shop-1-s1'), pr(8, 'shop-1-s2')]))
    expect(moved.stage).toBe('review')
    expect(isHerdrBuild({ ...moved, stage: 'build' })).toBe(false)
  })

  it('finds the pull request of a slice Claude only called done', () => {
    const item = build({ buildMarks: { S1: { state: 'done', pr: null, note: '' }, S2: { state: 'done', pr: 8, note: '' } } })
    expect(reviewableBuild(item, prMarks(item, [pr(7, 'shop-1-s1')])).stage).toBe('review')
  })

  it('waits while a slice is blocked, and never moves a build that is not in herdr or not in Build', () => {
    const blocked = build({ buildMarks: { S2: { state: 'blocked', pr: null, note: 'needs a flag' } } })
    const prs = [pr(7, 'shop-1-s1'), pr(8, 'shop-1-s2')]
    expect(reviewableBuild(blocked, prMarks(blocked, prs)).stage).toBe('build')
    expect(isHerdrBuild(build({ launch: { mode: 'stacked', parallel: 2, started: [], at: '' } }))).toBe(false)
    expect(isHerdrBuild(build({ stage: 'ship' }))).toBe(false)
    expect(isHerdrBuild(build({ archived: true }))).toBe(false)
    const later = build({ stage: 'verify' })
    expect(reviewableBuild(later, prMarks(later, prs))).toBe(later)
  })
})
