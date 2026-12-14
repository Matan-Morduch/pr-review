import { describe, expect, it } from 'vitest'
import { NOWHERE, placesOf, placeText, teamsOf, ticketNamed, titleInPlace } from './projectOf'

const REPO = 'anchor-g/mono'
const pr = (number: number, title: string, tickets: string[] = []) => ({ repo: REPO, number, title, tickets })
const billing = {
  ticket: 'ANCR-1',
  title: 'Billing history export',
  tickets: [{ id: 'ANCR-1', title: 'Billing history export' }, { id: 'ANCR-2', title: 'CSV download' }, { id: 'ANCR-3', title: 'Totals are wrong' }],
  prs: [pr(10, 'S1 Table [ANCR-1]'), pr(11, 'Download [ANCR-2]'), pr(12, 'Fix totals', ['ANCR-1', 'ANCR-3'])],
}
const fees = { ticket: 'ANCR-7', title: 'Late fees', tickets: [{ id: 'ANCR-7', title: 'Late fees' }], prs: [pr(20, 'Fees')] }
const places = placesOf([billing, fees])
const says = (place: ReturnType<typeof places.of>) => placeText(place)

describe('the project of a ticket', () => {
  it('the parent ticket is the project, its sub-ticket is under it', () => {
    expect(places.of('ANCR-1')).toEqual({ project: { id: 'ANCR-1', name: 'Billing history export' }, sub: null })
    expect(places.of('ancr-2')).toEqual({ project: { id: 'ANCR-1', name: 'Billing history export' }, sub: { id: 'ANCR-2', name: 'CSV download' } })
    expect(says(places.of('ANCR-2'))).toBe('Billing history export (ANCR-1) › CSV download (ANCR-2)')
  })

  it('a ticket without a parent is a project of its own', () => {
    expect(places.of('ANCR-99')).toEqual({ project: { id: 'ANCR-99', name: '' }, sub: null })
    expect(placesOf([billing], { tickets: [{ ticket: 'ANCR-99', title: 'Sync stuck', project: null }] }).of('ANCR-99')).toEqual({ project: { id: 'ANCR-99', name: 'Sync stuck' }, sub: null })
  })

  it('a sub-ticket you also track stays under its parent, with everything in it', () => {
    const nested = { ticket: 'ANCR-2', title: 'CSV download', tickets: [{ id: 'ANCR-2', title: 'CSV download' }, { id: 'ANCR-5', title: 'Separator' }], prs: [pr(30, 'Separator'), pr(31, 'Semicolons [ANCR-5]')] }
    for (const order of [[billing, nested], [nested, billing]]) {
      const both = placesOf(order)
      expect(says(both.of('ANCR-2'))).toBe('Billing history export (ANCR-1) › CSV download (ANCR-2)')
      expect(says(both.of('ANCR-5'))).toBe('Billing history export (ANCR-1) › Separator (ANCR-5)')
      expect(says(both.ofPr({ repo: REPO, number: 30 }))).toBe('Billing history export (ANCR-1) › CSV download (ANCR-2)')
      expect(says(both.ofPr({ repo: REPO, number: 31 }))).toBe('Billing history export (ANCR-1) › Separator (ANCR-5)')
    }
  })

  it('two projects that list each other do not loop', () => {
    const left = { ticket: 'ANCR-1', title: 'A', tickets: [{ id: 'ANCR-2', title: 'B' }], prs: [] }
    const right = { ticket: 'ANCR-2', title: 'B', tickets: [{ id: 'ANCR-1', title: 'A' }], prs: [] }
    expect(placesOf([left, right]).of('ANCR-1').project).not.toBeNull()
  })

  it('a bug only the bug poll knows is under its project; one nobody lists goes under the project it was asked for', () => {
    const more = placesOf([billing], { tickets: [{ ticket: 'ANCR-50', title: 'Slow export', project: 'ANCR-1' }] })
    expect(says(more.of('ANCR-50'))).toBe('Billing history export (ANCR-1) › Slow export (ANCR-50)')
    expect(says(places.of('ANCR-51', 'ANCR-1'))).toBe('Billing history export (ANCR-1) › ANCR-51')
  })

  it('a feature that is built before its ticket is tracked is a project of its own', () => {
    expect(placesOf([billing], { features: [{ ticket: 'ANCR-60', title: 'Waive fees' }] }).of('ANCR-60')).toEqual({ project: { id: 'ANCR-60', name: 'Waive fees' }, sub: null })
    expect(placesOf([billing], { features: [{ ticket: 'ANCR-2', title: 'CSV' }] }).of('ANCR-2').project?.id).toBe('ANCR-1')
  })
})

describe('the project of a PR', () => {
  it('names the sub-ticket of its title first, then a linked one', () => {
    expect(says(places.ofPr({ repo: REPO, number: 10 }))).toBe('Billing history export (ANCR-1)')
    expect(says(places.ofPr({ repo: REPO.toUpperCase(), number: 11 }))).toBe('Billing history export (ANCR-1) › CSV download (ANCR-2)')
    expect(says(places.ofPr({ repo: REPO, number: 12 }))).toBe('Billing history export (ANCR-1) › Totals are wrong (ANCR-3)')
    expect(places.ofPr({ repo: 'other/repo', number: 10 })).toBe(NOWHERE)
  })
})

it('while Linear does not answer the title is the id, and the id is not shown twice', () => {
  const blind = placesOf([{ ticket: 'ANCR-1', title: 'ANCR-1', tickets: [{ id: 'ANCR-1', title: '' }], prs: [] }])
  expect(blind.of('ANCR-1')).toEqual({ project: { id: 'ANCR-1', name: '' }, sub: null })
  expect(placeText(blind.of('ANCR-1'))).toBe('ANCR-1')
})

describe('a ticket no project lists, with what Linear says about it', () => {
  const family = (title: string, ...parents: [string, string][]) => ({ title, parents: parents.map(([id, name]) => ({ id, title: name })) })
  const linear = placesOf([billing], {
    families: {
      'ANCR-9365': family('Unvoid restores the counts', ['ANCR-9070', 'Void and unvoid bugs']),
      'ANCR-9070': family('Void and unvoid bugs'),
      'ANCR-8360': family('Remove the adapters'),
      'ANCR-2001': family('Deep one', ['ANCR-2', 'CSV download'], ['ANCR-1', 'Billing history export'], ['ANCR-351', 'An old epic']),
      'ANCR-2002': family('Slice', ['ANCR-2003', 'Story'], ['ANCR-2004', 'Epic']),
    },
    prTickets: { 'pr:anchor-g/mono#14860': 'ANCR-9365', 'pr:anchor-g/mono#13569': 'ANCR-8360', 'pr:anchor-g/mono#10': 'ANCR-8360' },
  })
  it('goes under its real parent', () => {
    expect(says(linear.of('ANCR-9365'))).toBe('Void and unvoid bugs (ANCR-9070) › Unvoid restores the counts (ANCR-9365)')
    expect(says(linear.ofPr({ repo: REPO, number: 14860 }))).toBe('Void and unvoid bugs (ANCR-9070) › Unvoid restores the counts (ANCR-9365)')
    expect(linear.of('ANCR-9070')).toEqual({ project: { id: 'ANCR-9070', name: 'Void and unvoid bugs' }, sub: null })
    expect(linear.of('ANCR-2002').project?.id).toBe('ANCR-2004')
  })
  it('a project you track counts before the epic above it', () => expect(says(linear.of('ANCR-2001'))).toBe('Billing history export (ANCR-1) › Deep one (ANCR-2001)'))
  it('without a parent it is its own project', () => expect(linear.ofPr({ repo: REPO, number: 13569 })).toEqual({ project: { id: 'ANCR-8360', name: 'Remove the adapters' }, sub: null }))
  it('a PR of a project stays there, whatever else it names', () => expect(linear.ofPr({ repo: REPO, number: 10 }).project?.id).toBe('ANCR-1'))
})

it('reads a ticket only of the teams you work in', () => {
  const teams = teamsOf([{ ticket: 'ANCR-1' }])
  expect(ticketNamed(['fix(billing): [ANCR-9365] unvoid', 'b'], teams)).toBe('ANCR-9365')
  expect(ticketNamed(['Fix UTF-8 names', 'matan/ancr-12-names'], teams)).toBe('ANCR-12')
  expect(ticketNamed(['Fix UTF-8 names', 'fix-14860'], teams)).toBeNull()
})

it('a title does not repeat the project beside it, and still names a sub-ticket', () => {
  const project = { id: 'ANCR-1', name: 'Returns' }
  expect(titleInPlace('Claude answered · Returns', { project, sub: null })).toBe('Claude answered')
  expect(titleInPlace('Your go · Returns · blocks the build', { project, sub: null })).toBe('Your go · blocks the build')
  expect(titleInPlace('Claude answered · Returns and more', { project, sub: null })).toBe('Claude answered · Returns and more')
  expect(titleInPlace('Claude answered · Returns', { project, sub: { id: 'ANCR-2', name: 'Returns' } })).toBe('Claude answered · Returns')
  expect(titleInPlace('Ready to review · #10', { project, sub: null })).toBe('Ready to review · #10')
})
