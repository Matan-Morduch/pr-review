import { describe, expect, it } from 'vitest'
import { parsePatch } from '../../lib/diff'
import type { Section } from '../../review/types'
import { countMerged, laterBugs, type MergedPr, readShareOf, reviewNumbers } from './reviewNumbers'

const now = Date.parse('2026-12-13T10:00:00.000Z')
const ago = (days: number) => new Date(now - days * 24 * 60 * 60_000).toISOString()
const diff = (lines: string[]) => parsePatch(`@@ -1,9 +1,9 @@\n${lines.join('\n')}`)
const keysOf = (parsed: ReturnType<typeof diff>, text: string) => parsed.lines.filter((line) => line.text.includes(text)).map((line) => line.key)
const step = (over: Partial<Section>): Section => ({ id: 's', parentId: null, title: 't', why: '', changedSinceLastCycle: false, keys: {}, ...over })

const parsed = diff(['+charge the oldest card', '+send the email to the client', ' context', '+rename one', '-old text of the code', '+}'])
const merge = (over: Partial<Parameters<typeof countMerged>[0]> = {}): MergedPr =>
  countMerged({
    pr: 'a/b#1', mergedAt: ago(2), diffs: new Map([['a.go', parsed]]), bug: null, isLogic: () => false, isRead: (_path, key) => keysOf(parsed, 'email').includes(key),
    cycles: [{ sections: [step({ tag: 'plumbing', keys: { 'a.go': [...keysOf(parsed, 'charge'), ...keysOf(parsed, 'email')] } }), step({ tag: 'mechanical', keys: { 'a.go': keysOf(parsed, 'rename') } })] }],
    ...over,
  })

describe('the lines you read of a merged PR', () => {
  it('are counted by tag, and lines no order placed count too', () => {
    expect(merge().tags).toEqual({ plumbing: { lines: 2, read: 1 }, mechanical: { lines: 1, read: 0 }, 'no tag': { lines: 2, read: 0 } })
  })
  it('a later order and your "This is logic" win', () => {
    const cycles = [{ sections: [step({ tag: 'mechanical', keys: { 'a.go': keysOf(parsed, 'charge') } })] }, { sections: null }, { sections: [step({ tag: 'plumbing', keys: { 'a.go': keysOf(parsed, 'charge') } })] }]
    expect(merge({ cycles }).tags.plumbing).toEqual({ lines: 1, read: 0 })
    expect(merge({ cycles, isLogic: () => true }).tags.logic).toEqual({ lines: 1, read: 0 })
  })
  it('keeps only unread lines that say something', () => expect(merge().unread.flatMap((entry) => entry.lines)).toHaveLength(1))
})

describe('bugs found later in lines you did not read', () => {
  const fix = (lines: string[], over: Partial<Parameters<typeof countMerged>[0]> = {}) => merge({ pr: 'a/b#9', mergedAt: ago(1), bug: 'ANCR-9', diffs: new Map([['a.go', diff(lines)]]), ...over })
  it('a fix that takes out such a line', () => expect(laterBugs([merge(), fix(['-  charge the oldest card', '+charge the default card'])])).toEqual([{ ticket: 'ANCR-9', tag: 'plumbing', pr: 'a/b#1', at: ago(1) }]))
  it('not a line you read, another file, a fix that came before, or a PR that fixes no bug', () => {
    expect(laterBugs([merge(), fix(['-send the email to the client'])])).toEqual([])
    expect(laterBugs([merge(), fix(['-charge the oldest card'], { diffs: new Map([['b.go', diff(['-charge the oldest card'])]]) })])).toEqual([])
    expect(laterBugs([merge(), fix(['-charge the oldest card'], { mergedAt: ago(3) })])).toEqual([])
    expect(laterBugs([merge(), fix(['-charge the oldest card'], { bug: null })])).toEqual([])
  })
})

describe('the weekly number', () => {
  it('compares this week with the oldest week that has one', () => {
    const numbers = reviewNumbers([merge(), merge({ pr: 'a/b#2', mergedAt: ago(26), isRead: () => true }), merge({ pr: 'a/b#3', mergedAt: ago(50) })], now)
    expect(numbers.thisWeek).toMatchObject({ prs: 1, lines: 5, read: 1, percent: 20 })
    expect(numbers.lastWeeks.map((week) => week.percent)).toEqual([null, null, 100, null])
    expect(readShareOf(numbers)).toMatchObject({ percent: 20, before: { percent: 100, weeks: 3 }, tags: [{ tag: 'plumbing', lines: 2, percent: 50 }, { tag: 'mechanical', percent: 0 }, { tag: 'no tag', lines: 2 }], laterBugs: [] })
  })
  it('says nothing when nothing merged', () => expect(readShareOf(reviewNumbers([], now))).toBeNull())
})
