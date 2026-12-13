import { describe, expect, it } from 'vitest'
import { type ClosedFeature, ended, openEntries, pointersOf, reopenedBy, reopenText, type SeenBug, unknownPointers } from './reopen'

const at = (day: number) => new Date(Date.UTC(2026, 11, day, 9)).toISOString()
const bug = (over: Partial<SeenBug> = {}): SeenBug => ({ id: 'AB-9', title: 'A returned invoice shows the wrong total', state: 'Todo', stateType: 'unstarted', url: '', assignee: null, creator: 'Quinn', createdAt: at(13), parent: null, prs: [], labels: ['Bug'], description: '', links: [], ...over })
const feature = (over: Partial<ClosedFeature> = {}): ClosedFeature => ({ ticket: 'AB-1', title: 'Return an invoice', closedAt: at(10), tickets: ['AB-1', 'AB-2'], prs: [{ repo: 'acme/app', number: 14737 }], archived: false, ...over })

describe('what a bug points at', () => {
  it('reads numbers and links, and nothing that only looks like them', () => {
    const text = 'Since #14737, see https://github.com/acme/app/pull/12 and https://x.dev/a#55 and item&#39;s C#7'
    expect(pointersOf(bug({ description: text, links: [{ repo: 'acme/app', number: 12 }] }))).toEqual([{ repo: 'acme/app', number: 12 }, { repo: null, number: 14737 }])
  })
})

describe('a closed feature comes back', () => {
  it.each([
    ['the number of its PR', bug({ description: 'Broken since #14737' }), '#14737'],
    ['a link to its PR', bug({ title: 'See https://github.com/acme/app/pull/14737' }), '#14737'],
    ['an attached PR', bug({ links: [{ repo: 'Acme/App', number: 14737 }] }), '#14737'],
    ['its ticket', bug({ parent: 'AB-2' }), 'AB-2'],
  ])('through %s', (_how, found, pointsAt) => {
    expect(reopenedBy([feature()], [found], [], at(13))).toMatchObject([{ ticket: 'AB-1', by: 'AB-9', pointsAt, closedAt: at(10) }])
  })
  it.each([
    ['another repository', bug({ description: 'https://github.com/acme/other/pull/14737' })],
    ['an older bug', bug({ description: '#14737', createdAt: at(9) })],
    ['a bug that is done', bug({ description: '#14737', stateType: 'completed' })],
    ['a bug about something else', bug({ description: '#14' })],
  ])('but not through %s', (_how, found) => expect(reopenedBy([feature()], [found], [], at(13))).toEqual([]))
  it('once per bug, also after you closed it again', () => {
    const [entry] = reopenedBy([feature()], [bug({ description: '#14737' })], [], at(13))
    const closed = ended([entry], 'AB-1', at(14))
    expect(openEntries(closed)).toEqual([])
    expect(openEntries(ended([entry], 'AB-1', at(12)))).toEqual([entry])
    expect(reopenedBy([feature()], [bug({ description: '#14737' })], closed, at(15))).toEqual([])
  })
  it('says why and when it was closed', () => {
    const [entry] = reopenedBy([feature()], [bug({ description: '#14737' })], [], at(13))
    expect(reopenText(entry, Date.parse(at(13)))).toBe('AB-9 points at #14737: A returned invoice shows the wrong total · was closed 3 days ago')
    expect(reopenText({ ...entry, bug: null, closedAt: null, text: 'errors in the log' }, 0)).toBe('The check in production found something: errors in the log')
  })
  it('asks GitHub only about numbers nobody owns, when an archived feature has no list of PRs', () => {
    const bugs = [bug({ description: '#14737 and #15' })]
    expect(unknownPointers([feature(), feature({ ticket: 'AB-5', archived: true, prs: [] })], bugs)).toEqual([15])
    expect(unknownPointers([feature()], bugs)).toEqual([])
  })
})
