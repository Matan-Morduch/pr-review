import { describe, expect, it } from 'vitest'
import { parsePatch } from '../lib/diff'
import { cycleText, hasWideNumbers, noStepsText, stepStat, unorderedText } from './prWords'

describe('words of a PR without steps', () => {
  it('says what is left, and nothing is left when every line is viewed', () => {
    expect(unorderedText(2, 40, null)).toBe('2 files, 40 changed lines left to read. No steps: the files in their own order.')
    expect(unorderedText(1, 1, 'merged')).toBe('1 file. No steps: the files in their own order.')
    expect(unorderedText(4, 0, null)).toBe('4 files. You viewed every changed line.')
  })

  it('offers an order only while there is something to order', () => {
    expect(noStepsText(3, null)).toContain('No steps yet')
    // While a PR merges, or its merge stopped, no button prepares the review.
    expect(noStepsText(3, null)).not.toContain('Press')
    expect(noStepsText(0, null)).toBe('No steps: nothing is left to read.')
    expect(noStepsText(5, 'closed')).toBe('This PR was closed before its review was prepared. Its files are on the right.')
  })
})

describe('the numbers of a file inside a step', () => {
  it('count the lines of the step, not of the whole file', () => {
    const { lines } = parsePatch('@@ -1,2 +1,3 @@\n same\n-old\n+new\n+more')
    expect(stepStat(lines)).toEqual({ additions: 2, deletions: 1 })
    expect(stepStat(lines.slice(0, 1))).toEqual({ additions: 0, deletions: 0 })
  })
})

describe('line numbers', () => {
  it('get more room from five digits on', () => {
    expect(hasWideNumbers(parsePatch('@@ -9999,1 +9999,1 @@\n same').lines)).toBe(false)
    expect(hasWideNumbers(parsePatch('@@ -9999,2 +9999,2 @@\n same\n-old\n+new').lines)).toBe(true)
  })
})

describe('a review cycle', () => {
  it('says nothing was asked instead of an empty list', () => {
    expect(cycleText(0, false)).toBe('Nothing asked yet')
    expect(cycleText(0, true)).toBe('Nothing was asked')
    expect(cycleText(1, false)).toBe('1 request')
    expect(cycleText(3, true)).toBe('3 requests')
  })
})
