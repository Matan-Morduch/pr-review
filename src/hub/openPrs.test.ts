import { describe, expect, it } from 'vitest'
import { placesOf } from '../factory/projectOf'
import { groupByProject, groupLine, type OpenPr, stackedRows } from './openPrs'

const pr = (number: number, extra: Partial<OpenPr> = {}): OpenPr => ({
  repo: 'anchor-g/mono',
  number,
  title: `PR ${number}`,
  url: `https://github.com/anchor-g/mono/pull/${number}`,
  draft: false,
  updatedAt: `2026-12-08T0${number % 10}:00:00Z`,
  base: 'master',
  head: `branch-${number}`,
  ...extra,
})

it('groups by the real project, also one that is not tracked, and PRs without a ticket last', () => {
  const places = placesOf([{ ticket: 'ANCR-1', title: 'First', tickets: [], prs: [{ repo: 'anchor-g/mono', number: 1, title: 'a', tickets: [] }] }], { families: { 'ANCR-9': { title: 'Unvoid', parents: [{ id: 'ANCR-8', title: 'Void bugs' }] } }, prTickets: { 'pr:anchor-g/mono#2': 'ANCR-9' } })
  const groups = groupByProject([pr(3, { updatedAt: '2026-12-09' }), pr(1, { updatedAt: '2026-12-01' }), pr(2, { updatedAt: '2026-12-05' })], places)
  expect(groups.map((group) => [group.ticket, group.title, group.prs.map(({ number }) => number)])).toEqual([['ANCR-8', 'Void bugs', [2]], ['ANCR-1', 'First', [1]], ['', '', [3]]])
})

describe('a stack reads as a stack', () => {
  const shown = (prs: OpenPr[]) => stackedRows(prs).map(({ pr: { number }, depth }) => [number, depth])
  it('puts every PR under the one it is based on, lowest number first, and leaves the others where they were', () => {
    expect(shown([pr(9), pr(4, { base: 'branch-3' }), pr(5, { base: 'branch-3' }), pr(3, { base: 'branch-2' }), pr(2), pr(1)])).toEqual([[9, 0], [2, 0], [3, 1], [4, 2], [5, 2], [1, 0]])
  })
  it('a parent that is not in the list, or is in another repository, leaves the PR on its own', () => {
    expect(shown([pr(2, { base: 'branch-1' }), pr(1, { repo: 'anchor-g/other' })])).toEqual([[2, 0], [1, 0]])
  })
  it('shows every PR once, also when two point at each other', () => {
    expect(shown([pr(1, { base: 'branch-2' }), pr(2, { base: 'branch-1' })])).toEqual([[1, 0], [2, 1]])
  })
})

it('a closed project says how many are open, how many are stacked and what waits for you', () => {
  expect(groupLine([pr(1), pr(2, { base: 'branch-1' }), pr(3)], ['you', 'stopped', undefined])).toBe('3 open · 2 stacked · 1 stopped · 1 for you')
  expect(groupLine([pr(1)], ['waiting'])).toBe('1 open')
})
