import { describe, expect, it } from 'vitest'
import { broughtBack, type ClosedFeature, ended, ignoredNow, openEntries, pointersOf, type Reopened, reopenAsks, reopenedBy, reopenText, type SeenBug, settledBySelf, unknownPointers, waitingEntries } from './reopen'

const at = (day: number) => new Date(Date.UTC(2026, 11, day, 9)).toISOString()
const bug = (over: Partial<SeenBug> = {}): SeenBug => ({ id: 'AB-9', title: 'A returned invoice shows the wrong total', state: 'Todo', stateType: 'unstarted', url: '', assignee: null, creator: 'Quinn', createdAt: at(13), parent: null, prs: [], labels: ['Bug'], description: '', links: [], ...over })
const feature = (over: Partial<ClosedFeature> = {}): ClosedFeature => ({ ticket: 'AB-1', title: 'Return an invoice', closedAt: at(10), tickets: ['AB-1', 'AB-2'], prs: [{ repo: 'acme/app', number: 14737 }], archived: false, ...over })

describe('what a bug points at', () => {
  it('reads numbers and links, and nothing that only looks like them', () => {
    const text = 'Since #14737, see https://github.com/acme/app/pull/12 and https://x.dev/a#55 and item&#39;s C#7'
    expect(pointersOf(bug({ description: text, links: [{ repo: 'acme/app', number: 12 }] }))).toEqual([{ repo: 'acme/app', number: 12 }, { repo: null, number: 14737 }])
  })
})

describe('a bug belongs to a closed feature', () => {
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
    const [back] = broughtBack([entry], 'AB-1')
    const closed = ended([back], 'AB-1', at(14))
    expect(openEntries(closed)).toEqual([])
    expect(openEntries(ended([back], 'AB-1', at(12)))).toEqual([back])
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

describe('you are asked before a closed feature is opened', () => {
  const [byBug] = reopenedBy([feature()], [bug({ description: '#14737' })], [], at(13))
  const byCheck: Reopened = { ...byBug, by: 'job-1', bug: null, pointsAt: '', text: '3 errors in the log', at: at(14) }
  it('the feature stays closed while it waits', () => {
    expect(openEntries([byBug, byCheck])).toEqual([])
    expect(waitingEntries([byBug, byCheck])).toHaveLength(2)
  })
  it('an entry of before the question is already back, and asks nothing', () => {
    const { waits: _waits, ...old } = byBug
    expect(openEntries([old])).toEqual([old])
    expect(reopenAsks([old], 0)).toEqual([])
  })
  it('one question per feature, and the check in production speaks first', () => {
    const now = Date.parse(at(14))
    expect(reopenAsks([byBug], now)).toEqual([{ ticket: 'AB-1', title: 'Return an invoice', by: ['AB-9'], check: null, detail: 'AB-9 points at #14737: A returned invoice shows the wrong total · was closed 4 days ago', at: at(13) }])
    expect(reopenAsks([byBug, byCheck, { ...byBug, ticket: 'AB-5' }], now)).toMatchObject([{ ticket: 'AB-1', by: ['AB-9', 'job-1'], check: 'job-1', detail: '3 errors in the log · and 1 more · was closed 4 days ago' }, { ticket: 'AB-5' }])
  })
  it('Reopen brings the feature back with all that was found on it', () => {
    expect(openEntries(broughtBack([byBug, byCheck, { ...byBug, ticket: 'AB-5' }], 'AB-1')).map((entry) => entry.by)).toEqual(['AB-9', 'job-1'])
  })
  it('Ignore keeps it closed, and the same bug never asks again; a later one does', () => {
    const left = ignoredNow([byBug, byCheck], 'AB-1', ['AB-9'], at(15))
    expect(waitingEntries(left)).toEqual([byCheck])
    expect(left[0]).toMatchObject({ ignored: true, endedAt: at(15) })
    expect(reopenedBy([feature()], [bug({ description: '#14737' }), bug({ id: 'AB-10', description: '#14737' })], left, at(16)).map((entry) => entry.by)).toEqual(['AB-10'])
    expect(broughtBack(left, 'AB-1')[0]).toEqual(left[0])
  })
  it('the question goes when the bug is closed or the feature is open again', () => {
    const none = new Set<string>()
    const closedBug = { ...byBug, bug: byBug.bug && { ...byBug.bug, stateType: 'canceled' } }
    expect(waitingEntries(settledBySelf([byBug, closedBug, byCheck], none, at(15)))).toEqual([byBug, byCheck])
    expect(waitingEntries(settledBySelf([byBug, byCheck], new Set(['AB-1']), at(15)))).toEqual([])
  })
})
