import { describe, expect, it } from 'vitest'
import { fixedText, isSettled, openOfTestText, parseTestSettled, settledWords, settleMark } from './testSettled'

const states: Record<number, 'open' | 'merged' | 'closed'> = { 1: 'open', 2: 'merged', 3: 'closed' }
const stateOf = (pr: number) => states[pr] ?? null

describe('what Claude on the project says is settled', () => {
  it('the block becomes plain words, with the pull request it names', () => {
    const { text, settled } = parseTestSettled('Done.\n<test-settled item="j-1:B0" pr="17138">The row\nrefreshes now</test-settled>\n<test-settled item="j-1:Q2">Keep the toast</test-settled>')
    expect(settled).toEqual([
      { job: 'j-1', kind: 'B', index: 0, pr: 17138, note: 'The row refreshes now' },
      { job: 'j-1', kind: 'Q', index: 2, pr: null, note: 'Keep the toast' },
    ])
    expect(text).toBe('Done.\n(Settled from the test on demo, #17138: The row refreshes now)\n(Settled from the test on demo: Keep the toast)')
    expect(parseTestSettled(' nothing ')).toEqual({ text: ' nothing ', settled: [] })
  })

  it('it is told what is open and by which id, and nothing when nothing is', () => {
    const text = openOfTestText({ job: 'j-1', bugs: [{ index: 0, title: 'A blank page' }], questions: [{ index: 1, text: 'Weekly?' }] })
    expect(text).toContain('- j-1:B0 bug: A blank page')
    expect(text).toContain('- j-1:Q1 question: Weekly?')
    expect(text).toContain('<test-settled item=')
    expect(openOfTestText({ job: 'j-1', bugs: [], questions: [] })).toBe('')
    expect(openOfTestText(null)).toBe('')
  })
})

it('the next test hears what was fixed and merged since', () => {
  const mark = (question: string, pr: number, at: string) => ({ project: 'A', job: 'j', question, state: 'settled' as const, pr, at })
  expect(fixedText([mark('Old', 2, '2026-01-01'), mark('Blank page', 2, '2026-01-03'), mark('Open one', 1, '2026-01-03')], stateOf, '2026-01-02')).toBe('- Blank page (#2)')
  expect(fixedText([], stateOf, null)).toBe('')
})

describe('the mark', () => {
  const settled = { pr: 2, note: 'Fixed' }
  it('keeps an answer you gave and adds its pull request', () => {
    const answered = { project: 'A', job: 'j', question: 'Q?', state: 'answered' as const, answer: 'Yes', at: 't' }
    expect(settleMark(answered, 'A', 'j', 'Q?', settled, 'now')).toEqual({ ...answered, note: 'Fixed', pr: 2 })
    expect(settleMark({ ...answered, state: 'skipped' }, 'A', 'j', 'Q?', { pr: null, note: '' }, 'now')).toEqual({ project: 'A', job: 'j', question: 'Q?', state: 'settled', at: 'now' })
  })

  it('a pull request closed without merging opens it again', () => {
    expect(isSettled({ state: 'settled', pr: 2 }, stateOf)).toBe(true)
    expect(isSettled({ state: 'settled' }, stateOf)).toBe(true)
    expect(isSettled({ state: 'settled', pr: 3 }, stateOf)).toBe(false)
    expect(isSettled({ state: 'answered' }, stateOf)).toBe(false)
  })

  it('says where the fix is', () => {
    expect(settledWords({ pr: 1 }, stateOf, false)).toBe('Fix in #1, not merged yet')
    expect(settledWords({ pr: 9 }, stateOf, false)).toBe('Fix in #9, not merged yet')
    expect(settledWords({ pr: 2 }, stateOf, false)).toBe('Fixed in #2 · the next test on demo checks it')
    expect(settledWords({ pr: 2 }, stateOf, true)).toBe('Fixed in #2 · checking on demo')
    expect(settledWords({ note: 'As designed' }, stateOf, false)).toBe('Settled: As designed')
  })
})
