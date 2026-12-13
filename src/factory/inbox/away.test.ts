import { describe, expect, it } from 'vitest'
import type { EventRow } from '../events'
import { awayNews, awayText, readVisit, visitNow } from './away'

const event = (type: string, over: Partial<EventRow> = {}): EventRow => ({ id: type + Math.random(), at: '2026-12-13T10:00:00Z', type, by: 'app', text: type, undoneAt: null, ...over })
const at = (time: string) => Date.parse(`2026-12-13T${time}:00Z`)

describe('while you were away', () => {
  it('says what the app did, in words', () => {
    const events = [
      event('job.done', { data: { kind: 'fix' } }),
      event('job.done', { data: { kind: 'fix' } }),
      event('ticket.moved', { ticket: 'ANCR-5790', data: { to: 'Ready for QA' } }),
      event('merge.merged', { pr: 'a/b#14734' }),
    ]
    expect(awayText(events)).toBe('The app opened 2 draft fixes, moved ANCR-5790 to Ready for QA, merged #14734.')
  })
  it('counts when there are many, and leaves out what you did or undid', () => {
    expect(awayText(['1', '2', '3'].map((number) => event('merge.merged', { pr: `a/b#${number}` })))).toBe('The app merged 3 PRs.')
    const yours = [event('merge.merged', { pr: 'a/b#1', by: 'you' }), event('ticket.moved', { ticket: 'ANCR-1', undoneAt: '2026-12-13T11:00:00Z' })]
    expect([awayText(yours), awayNews(yours).length]).toEqual(['', 0])
  })
  it('starts when you left, and keeps an absence you did not close', () => {
    const first = visitNow(readVisit(null), at('08:00'))
    expect(first.awaySince).toBeNull()
    expect(visitNow(first, at('08:10')).awaySince).toBeNull()
    const back = visitNow(first, at('10:00'))
    expect(back.awaySince).toBe('2026-12-13T08:00:00.000Z')
    expect(visitNow(back, at('12:00')).awaySince).toBe('2026-12-13T08:00:00.000Z')
    expect(readVisit('nonsense')).toEqual({ seenAt: null, awaySince: null })
  })
})
