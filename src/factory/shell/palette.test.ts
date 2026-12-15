import { describe, expect, it } from 'vitest'
import { matchesOf, type PaletteEntry, stepOf } from './palette'

const entry = (title: string, rank: number, over: Partial<PaletteEntry> = {}): PaletteEntry => ({ id: title, title, words: '', rank, ...over })
const entries = [
  entry('#14737 Ad-hoc return flow', 3, { words: 'ANCR-5737', href: '?pr=anchor-g%2Fmono%2314737' }),
  entry('Run… on ANCR-5737', 4),
  entry('ANCR-5737 Return an ad-hoc invoice', 2),
  entry('New…', 1, { words: 'create start feature bug task idea' }),
]

describe('⌘K', () => {
  it('puts the feature first, then its PRs, then its commands', () => {
    expect(matchesOf(entries, 'ancr-5737').map((match) => match.title).slice(0, 3)).toEqual(['ANCR-5737 Return an ad-hoc invoice', '#14737 Ad-hoc return flow', 'Run… on ANCR-5737'])
  })
  it('opens a pasted PR link first', () => {
    expect(matchesOf(entries, 'https://github.com/o/r/pull/9/files')[0]).toMatchObject({ title: 'Open #9', href: '?pr=o%2Fr%239' })
  })
  it('offers a PR or ticket the app does not know, but not twice', () => {
    expect(matchesOf(entries, '99999').map((match) => match.title)).toEqual(['Open #99999'])
    expect(matchesOf(entries, '14737').map((match) => match.title)).toEqual(['#14737 Ad-hoc return flow'])
    expect(matchesOf(entries, 'SCOUT-4').map((match) => match.title)).toEqual(['Open SCOUT-4'])
  })
  it('starts with the commands', () => {
    expect(matchesOf(entries, '').map((match) => match.title)).toEqual(['New…'])
    expect(matchesOf(entries, 'new')[0]?.title).toBe('New…')
    expect(matchesOf(Array.from({ length: 20 }, (_, index) => entry(`Command ${index}`, 0)), '')).toHaveLength(12)
  })
  it('puts a title that holds the words as typed before one that only holds them apart', () => {
    const items = [entry('Payout estimate says yesterday', 2), entry('Show a vendor their payout day on the invoice', 2)]
    expect(matchesOf(items, 'payout day').map((match) => match.title)).toEqual(['Show a vendor their payout day on the invoice', 'Payout estimate says yesterday'])
  })
  it('shows projects, then open work, then work in QA, then closed work, each in its own order', () => {
    const items = [
      entry('Bulk fix closed', 2, { group: 'closed' }),
      entry('Bulk fix in QA', 2, { group: 'qa' }),
      entry('Bulk fix open', 2, { group: 'open' }),
      entry('Bulk create', 2, { group: 'project' }),
      entry('Fix bulk closed', 2, { group: 'closed' }),
      entry('Fix bulk in QA', 2, { group: 'qa' }),
      entry('#1 Bulk PR', 3, { group: 'open' }),
      entry('Fix bulk open', 2, { group: 'open' }),
    ]
    expect(matchesOf(items, 'bulk').map((match) => match.title)).toEqual(['Bulk create', 'Bulk fix open', 'Fix bulk open', '#1 Bulk PR', 'Bulk fix in QA', 'Fix bulk in QA', 'Bulk fix closed', 'Fix bulk closed'])
  })
  it('puts a place, New… or a command first when its name starts with what you typed', () => {
    const items = [entry('Look for new requests', 5), entry('New bug', 2, { group: 'closed' }), entry('New…', 1), entry('New idea', 2, { group: 'project' })]
    expect(matchesOf(items, 'new').map((match) => match.title)).toEqual(['New…', 'New idea', 'New bug', 'Look for new requests'])
    const places = [entry('Settings dialog reset', 2, { group: 'open' }), entry('Settings', 1, { words: 'preferences' })]
    expect(matchesOf(places, 'set').map((match) => match.title)).toEqual(['Settings', 'Settings dialog reset'])
  })
  it('puts a place or command whose name does not start with what you typed after all the work', () => {
    const items = [entry('Work', 1, { words: 'items projects features' }), entry('Run… on the projects page', 4), entry('Old projects list', 2, { group: 'closed' }), entry('Projects board', 2, { group: 'project' })]
    expect(matchesOf(items, 'projects').map((match) => match.title)).toEqual(['Projects board', 'Old projects list', 'Work', 'Run… on the projects page'])
  })
  it('shows up to 30 matches, so closed work behind many open items still shows', () => {
    const many = [...Array.from({ length: 20 }, (_, index) => entry(`Bulk open ${index}`, 2, { group: 'open' })), entry('Bulk closed', 2, { group: 'closed' })]
    expect(matchesOf(many, 'bulk')).toHaveLength(21)
    expect(matchesOf(many, 'bulk').at(-1)?.title).toBe('Bulk closed')
    expect(matchesOf([...many, ...many.map((one) => ({ ...one, id: `${one.id}-again` }))], 'bulk')).toHaveLength(30)
  })
})

describe('⌘K keys', () => {
  it('moves down and up through the list and wraps around', () => {
    expect(stepOf('ArrowDown', 0, 3)).toBe(1)
    expect(stepOf('ArrowDown', 2, 3)).toBe(0)
    expect(stepOf('ArrowUp', 1, 3)).toBe(0)
    expect(stepOf('ArrowUp', 0, 3)).toBe(2)
  })
  it('stays put on an empty list and leaves other keys alone', () => {
    expect(stepOf('ArrowDown', 0, 0)).toBe(0)
    expect(stepOf('ArrowUp', 0, 0)).toBe(0)
    expect(stepOf('a', 1, 3)).toBeNull()
  })
})
