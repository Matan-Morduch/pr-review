import { describe, expect, it } from 'vitest'
import type { HubPr } from '../hub/hub'
import type { BuildRow } from './buildProgress'
import { reviewNext, stackOf, stackSummary } from './stack'
import { canOpenStage } from './work'

const pr = (number: number, change: Partial<HubPr> = {}): HubPr => ({
  repo: 'acme/shop',
  number,
  title: `Change ${number}`,
  url: `https://github.com/acme/shop/pull/${number}`,
  author: 'me',
  state: 'open',
  draft: true,
  baseRef: 'master',
  headRef: `branch-${number}`,
  headSha: 'abc',
  additions: 1,
  deletions: 0,
  mergedAt: null,
  tickets: ['SHOP-1'],
  parent: null,
  status: 'review',
  detail: '',
  behindParent: false,
  hasSession: false,
  ...change,
})

const row = (id: string, number: number | null): BuildRow => ({
  slice: { id, title: `Slice ${id}`, lane: 'main', dependsOn: [], tasks: 1, summary: '' },
  state: number === null ? 'waiting' : 'done',
  pr: number === null ? null : { number, title: '', url: '', headRef: '', draft: true, state: 'open', status: 'In review' },
  note: '',
})

describe('stackOf', () => {
  it('puts each slice next to its pull request, and keeps the project PRs outside the stack apart', () => {
    const { stack, others } = stackOf([row('S1', 1), row('S2', null)], [pr(1, { status: 'approved' }), pr(9, { bug: true }), pr(10, { state: 'closed' })])
    expect(stack.map((entry) => [entry.id, entry.pr?.number ?? null, entry.pr?.status ?? null])).toEqual([
      ['S1', 1, 'approved'],
      ['S2', null, null],
    ])
    expect(others.map((entry) => entry.number)).toEqual([9])
  })
})

describe('reviewNext', () => {
  it('is the first slice whose PR waits for you', () => {
    const { stack } = stackOf([row('S1', 1), row('S2', 2), row('S3', 3)], [pr(1, { status: 'approved' }), pr(2, { status: 'waiting' }), pr(3, { status: 'review' })])
    expect(reviewNext(stack)?.id).toBe('S3')
  })

  it('is nobody when every PR is approved', () => {
    const { stack } = stackOf([row('S1', 1)], [pr(1, { status: 'approved' })])
    expect(reviewNext(stack)).toBeNull()
  })
})

describe('stackSummary', () => {
  it('counts what has a PR, what is done, what has replies and what is behind', () => {
    const { stack } = stackOf([row('S1', 1), row('S2', 2), row('S3', 3), row('S4', null)], [pr(1, { status: 'merged' }), pr(2, { status: 'asks' }), pr(3, { behindParent: true })])
    expect(stackSummary(stack)).toBe('3 of 4 slices have a PR · 1 approved or merged · 1 with replies for you · 1 behind its parent')
  })
})

describe('canOpenStage', () => {
  const slices = [{ id: 'S1', title: '', lane: 'main', dependsOn: [], tasks: 1, summary: '' }]

  it('lets a split ticket move between build, review, ship and verify', () => {
    expect(['build', 'review', 'ship', 'verify'].map((stage) => canOpenStage({ kind: 'ticket', slices }, stage))).toEqual([true, true, true, true])
  })

  it('keeps the spec stages and other kinds to their own flow', () => {
    expect(canOpenStage({ kind: 'ticket', slices }, 'plan')).toBe(false)
    expect(canOpenStage({ kind: 'ticket', slices: [] }, 'review')).toBe(false)
    expect(canOpenStage({ kind: 'alert', slices }, 'review')).toBe(false)
  })
})
