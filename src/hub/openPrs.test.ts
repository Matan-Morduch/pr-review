import { describe, expect, it } from 'vitest'
import { placesOf } from '../factory/projectOf'
import { groupByProject, type OpenPr } from './openPrs'

const pr = (number: number, extra: Partial<OpenPr> = {}): OpenPr => ({
  repo: 'anchor-g/mono',
  number,
  title: `PR ${number}`,
  url: `https://github.com/anchor-g/mono/pull/${number}`,
  draft: false,
  updatedAt: `2026-12-08T0${number % 10}:00:00Z`,
  ...extra,
})

it('groups by the real project, also one that is not tracked, and PRs without a ticket last', () => {
  const places = placesOf([{ ticket: 'ANCR-1', title: 'First', tickets: [], prs: [{ repo: 'anchor-g/mono', number: 1, title: 'a', tickets: [] }] }], { families: { 'ANCR-9': { title: 'Unvoid', parents: [{ id: 'ANCR-8', title: 'Void bugs' }] } }, prTickets: { 'pr:anchor-g/mono#2': 'ANCR-9' } })
  const groups = groupByProject([pr(3, { updatedAt: '2026-12-09' }), pr(1, { updatedAt: '2026-12-01' }), pr(2, { updatedAt: '2026-12-05' })], places)
  expect(groups.map((group) => [group.ticket, group.title, group.prs.map(({ number }) => number)])).toEqual([['ANCR-8', 'Void bugs', [2]], ['ANCR-1', 'First', [1]], ['', '', [3]]])
})
