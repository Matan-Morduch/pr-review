import { describe, expect, it } from 'vitest'
import { devtestLine } from './devtestLine'

describe('the one line of a dev test report', () => {
  it('says the score, the bugs, the questions and when', () => {
    expect(devtestLine({ title: 'Dev test', passed: 11, failed: 2, bugs: 2, questions: 5, ago: '1 hour ago' })).toBe('Dev test 11/13 passed · 2 bugs · 5 questions · 1 hour ago')
  })
  it('uses the singular and leaves out what is zero', () => {
    expect(devtestLine({ title: 'Dev test of this request', passed: 3, failed: 0, bugs: 1, questions: 0, ago: 'just now' })).toBe('Dev test of this request 3/3 passed · 1 bug · just now')
    expect(devtestLine({ title: 'Dev test', passed: 4, failed: 0, bugs: 0, questions: 1, ago: '2 days ago' })).toBe('Dev test 4/4 passed · 1 question · 2 days ago')
  })
})
