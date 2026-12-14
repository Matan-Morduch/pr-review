import { describe, expect, it } from 'vitest'
import { placesOf } from '../factory/projectOf'
import { groupByProject, groupOpenPrs, type OpenPr } from './openPrs'

const pr = (number: number, extra: Partial<OpenPr> = {}): OpenPr => ({
  repo: 'anchor-g/mono',
  number,
  title: `PR ${number}`,
  url: `https://github.com/anchor-g/mono/pull/${number}`,
  draft: false,
  updatedAt: `2026-12-08T0${number % 10}:00:00Z`,
  ...extra,
})
const project = (ticket: string, title: string, numbers: number[]) => ({ ticket, title, prs: numbers.map((number) => ({ repo: 'anchor-g/mono', number })) })

describe('open pull requests by project', () => {
  it('puts each PR under its project in the hub order, the rest last, newest first', () => {
    const groups = groupOpenPrs([pr(1), pr(2), pr(3), pr(4, { repo: 'anchor-g/playwright-e2e' })], [project('ANCR-2', 'Second', [3]), project('ANCR-1', 'First', [1, 2])])
    expect(groups.map((group) => [group.ticket, group.title, group.prs.map((item) => item.number)])).toEqual([
      ['ANCR-2', 'Second', [3]],
      ['ANCR-1', 'First', [2, 1]],
      ['', 'Not in a project', [4]],
    ])
  })

  it('leaves out projects with no open PR', () => {
    expect(groupOpenPrs([pr(5)], [project('ANCR-1', 'First', [1])]).map((group) => group.ticket)).toEqual([''])
  })

  it('opens a PR inside the app', async () => {
    const { appLinkOfPr } = await import('./openPrs')
    expect(appLinkOfPr('https://github.com/anchor-g/mono/pull/14235')).toBe('?pr=anchor-g%2Fmono%2314235&view=review')
    expect(appLinkOfPr('https://example.com/x')).toBeNull()
  })
})

it('groups by the real project, also one that is not tracked, and PRs without a ticket last', () => {
  const places = placesOf([{ ticket: 'ANCR-1', title: 'First', tickets: [], prs: [{ repo: 'anchor-g/mono', number: 1, title: 'a', tickets: [] }] }], { families: { 'ANCR-9': { title: 'Unvoid', parents: [{ id: 'ANCR-8', title: 'Void bugs' }] } }, prTickets: { 'pr:anchor-g/mono#2': 'ANCR-9' } })
  const groups = groupByProject([pr(3, { updatedAt: '2026-12-09' }), pr(1, { updatedAt: '2026-12-01' }), pr(2, { updatedAt: '2026-12-05' })], places)
  expect(groups.map((group) => [group.ticket, group.title, group.prs.map(({ number }) => number)])).toEqual([['ANCR-8', 'Void bugs', [2]], ['ANCR-1', 'First', [1]], ['', '', [3]]])
})
