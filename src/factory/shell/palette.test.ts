import { describe, expect, it } from 'vitest'
import { matchesOf, type PaletteEntry } from './palette'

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
  })
  it('puts a title that holds the words as typed before one that only holds them apart', () => {
    const items = [entry('Payout estimate says yesterday', 2), entry('Show a vendor their payout day on the invoice', 2)]
    expect(matchesOf(items, 'payout day').map((match) => match.title)).toEqual(['Show a vendor their payout day on the invoice', 'Payout estimate says yesterday'])
  })
})
