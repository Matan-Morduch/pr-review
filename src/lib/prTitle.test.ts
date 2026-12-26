import { describe, expect, it } from 'vitest'
import { prTitleParts, shortPrTitle, sliceWord } from './prTitle'

describe('a PR title in a list', () => {
  it.each([
    ["feat(go): [ANCR-5737] S1 — return an ad-hoc invoice whose replaced bank can't be charged (1 of 7)", 'S1', "return an ad-hoc invoice whose replaced bank can't be charged"],
    ['feat(frontend): [ANCR-5737] F1 — show the entry (7 of 7)', 'F1', 'show the entry'],
    ['S3 Ad-hoc return flow [ANCR-5737]', 'S3', 'Ad-hoc return flow'],
    ['S1 feat(go): [ANCR-5737] S1 — return it (1 of 7)', 'S1', 'return it'],
    ['refactor(relationships): [ANCR-8695] (3/3) move the response types into relationships/api', '', 'move the response types into relationships/api'],
    ['feat(drafts): [ANCR-8052] pricing foundation, table and price builder (1b of 7)', '', 'pricing foundation, table and price builder'],
    ['refactor(payouts)!: [ANCR-7729] [ANCR-7730] drop the alias', '', 'drop the alias'],
    ['chore: bump', '', 'bump'],
  ])('%s', (title, slice, text) => expect(prTitleParts(title)).toEqual({ slice, text }))
  it.each([
    'testbodyrepo 3/3 — cmd tests',
    'S3 bucket policy',
    'Note: this one is ours',
    'Show 3 of 4 columns',
  ])('keeps the words that are not noise: %s', (title) => expect(shortPrTitle(title)).toBe(title))
  it('says the slice once', () => {
    expect(shortPrTitle('S4 feat(go): [ANCR-1] S4 — email the client (4 of 7)')).toBe('Part 4 email the client')
    expect(shortPrTitle('feat(go): [ANCR-1] S4 — email the client', { slice: false })).toBe('email the client')
  })
  it('never ends up empty', () => {
    expect(shortPrTitle('[ANCR-1]')).toBe('[ANCR-1]')
    expect(shortPrTitle('fix: [ANCR-1]')).toBe('fix: [ANCR-1]')
    expect(shortPrTitle('S3')).toBe('S3')
  })
})

describe('the name of a part of a plan', () => {
  it.each([
    ['S1', 'Part 1'],
    ['S12b', 'Part 12b'],
    ['F1', 'Frontend part 1'],
    ['Setup', 'Setup'],
    ['', ''],
  ])('%s is %s', (slice, word) => expect(sliceWord(slice)).toBe(word))
})
