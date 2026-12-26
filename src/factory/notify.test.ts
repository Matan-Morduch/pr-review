import { NOWHERE } from './projectOf'
import { describe, expect, it } from 'vitest'
import type { InboxRow } from './inboxTypes'
import { type Entered, enteredOf, isLookingAt, linkOf, notificationsOf, type NotifyInput } from './notify'
import { START_QUIET_HOURS } from './quietHours'

const NOON = Date.parse('2026-12-13T12:00:00Z')
const MIN = 60_000

const row = (number: number, over: Partial<InboxRow> = {}): InboxRow => ({
  key: `merge:${number}`,
  item: `pr:o/r#${number}`,
  project: null,
  place: NOWHERE,
  pr: { id: `pr:o/r#${number}`, repo: 'o/r', number },
  rule: 'merge-stopped',
  bucket: 'blocked',
  what: 'Merge stopped',
  name: 'Payments',
  title: `Merge stopped · #${number}`,
  detail: 'Master needs a decision',
  since: null,
  blocks: 0,
  blocksText: null,
  effort: null,
  why: '',
  tone: 'stopped',
  shape: '■',
  primary: { label: 'Resolve', kind: 'open', href: `?pr=${encodeURIComponent(`o/r#${number}`)}` },
  secondary: [],
  mutable: false,
  signature: '',
  replies: null,
  deskKey: null,
  ...over,
})
const entered = (one: InboxRow, minutesAgo: number): Entered => ({ key: one.key, subject: one.item, at: NOON - minutesAgo * MIN })
const ask = (over: Partial<NotifyInput>) => notificationsOf({ blocked: [], entered: [], since: NOON - MIN, now: NOON, viewing: null, on: true, quietHours: { ...START_QUIET_HOURS, zone: 'UTC' }, ...over })

describe('what the Mac menu bar tells', () => {
  const [one, two, three, four] = [1, 2, 3, 4].map((number) => row(number))

  it('tells a row that became blocked since the last answer, and where to open it', () => {
    expect(ask({ blocked: [one], entered: [entered(one, 0.5)] })).toEqual({
      count: 1,
      until: '2026-12-13T12:00:00.000Z',
      notice: { id: one.item, title: 'Merge stopped · #1', body: 'Master needs a decision', link: linkOf(one) },
      blocked: [{ title: 'Merge stopped · #1', link: linkOf(one) }],
    })
  })
  it('tells nothing old: not on the first question, not twice', () => {
    expect(ask({ blocked: [one], entered: [entered(one, 0.5)], since: null }).notice).toBeNull()
    expect(ask({ blocked: [one], entered: [entered(one, 5)] }).notice).toBeNull()
    const first = ask({ blocked: [one], entered: [entered(one, 0)] })
    expect(first.notice).not.toBeNull()
    expect(ask({ blocked: [one], entered: [entered(one, 0)], since: Date.parse(first.until), now: NOON + MIN }).notice).toBeNull()
  })
  it('tells nothing that was solved meanwhile', () => {
    expect(ask({ entered: [entered(one, 0.5)] })).toMatchObject({ count: 0, notice: null })
  })
  it('bundles several into one that opens Work', () => {
    const { notice } = ask({ blocked: [one, two, three, four], entered: [one, two, three, four].map((each) => entered(each, 0.5)) })
    expect(notice).toEqual({ id: 'several', title: '4 things are blocked on you', body: 'Merge stopped · #1\nMerge stopped · #2\nMerge stopped · #3\nand 1 more', link: '?at=work' })
  })
  it('tells a subject once in ten minutes, whatever it needs', () => {
    const question = row(1, { key: 'question:1', title: 'Question from Claude · #1' })
    const all = [entered(one, 9), entered(question, 0.5)]
    expect(ask({ blocked: [question], entered: all }).notice).toBeNull()
    expect(ask({ blocked: [question], entered: [entered(one, 11), entered(question, 0.5)] }).notice?.title).toBe('Question from Claude · #1')
    expect(ask({ blocked: [one, question], entered: [entered(one, 0.6), entered(question, 0.5)] }).notice?.title).toBe('Merge stopped · #1')
  })
  it('a subject held back does not hold back the next one for longer', () => {
    const again = (minutes: number) => ({ ...entered(one, minutes) })
    expect(ask({ blocked: [one], entered: [again(12), again(6), again(0.5)] }).notice).not.toBeNull()
  })
  it('is silent in quiet hours and when switched off, but still counts', () => {
    const night = Date.parse('2026-12-13T23:00:00Z')
    const late = { key: one.key, subject: one.item, at: night - MIN / 2 }
    expect(ask({ blocked: [one], entered: [late], now: night, since: night - MIN })).toMatchObject({ count: 1, notice: null })
    expect(ask({ blocked: [one], entered: [entered(one, 0.5)], on: false })).toMatchObject({ count: 1, notice: null })
  })
  it('what came at night is not told in the morning', () => {
    const morning = Date.parse('2026-12-14T08:01:00Z')
    expect(ask({ blocked: [one], entered: [{ key: one.key, subject: one.item, at: Date.parse('2026-12-14T03:00:00Z') }], now: morning, since: Date.parse('2026-12-13T19:00:00Z') }).notice).toBeNull()
  })
  it('leaves out what you are looking at', () => {
    expect(ask({ blocked: [one, two], entered: [entered(one, 0.5), entered(two, 0.5)], viewing: '?pr=o/r%231&tab=claude' }).notice?.title).toBe('Merge stopped · #2')
    for (const viewing of ['?at=work', '?at=work&in=ANCR-1', '?at=inbox']) expect(ask({ blocked: [one], entered: [entered(one, 0.5)], viewing }).notice).toBeNull()
    for (const viewing of ['?at=work&view=pulls', '?at=work&filter=archived', '?at=activity']) expect(ask({ blocked: [one], entered: [entered(one, 0.5)], viewing }).notice).not.toBeNull()
  })
})

describe('looking at it', () => {
  it('knows the item page, the work page and a short PR address', () => {
    expect(isLookingAt(row(1), '?item=pr:o/r%231')).toBe(true)
    expect(isLookingAt(row(1), '?pr=1', 'o/r')).toBe(true)
    expect(isLookingAt(row(1), '?pr=1', 'o/other')).toBe(false)
    const card = row(1, { pr: null, item: 'feature:ANCR-1', primary: { label: 'Answer', kind: 'answer', href: '?work=w-abc123' } })
    expect(isLookingAt(card, '?work=w-abc123')).toBe(true)
    expect(isLookingAt(card, '?work=w-other1')).toBe(false)
    expect(isLookingAt(card, '')).toBe(false)
    expect(isLookingAt(card, null)).toBe(false)
  })
})

describe('the rows that became blocked, from the log', () => {
  it('reads only those, with the subject when it is known', () => {
    const base = { id: '1', by: 'app' as const, text: '' }
    const at = new Date(NOON).toISOString()
    expect(
      enteredOf(
        [
          { ...base, at, type: 'blocked.entered', item: 'pr:o/r#1', data: { key: 'merge:1' } },
          { ...base, at, type: 'blocked.entered', data: { key: 'old' } },
          { ...base, at, type: 'blocked.left', data: { key: 'merge:1' } },
          { ...base, at: new Date(NOON - 5 * MIN).toISOString(), type: 'blocked.entered', data: { key: 'before' } },
        ],
        NOON - MIN,
      ),
    ).toEqual([
      { key: 'merge:1', subject: 'pr:o/r#1', at: NOON },
      { key: 'old', subject: 'old', at: NOON },
    ])
  })
})
