import { describe, expect, it } from 'vitest'
import { plainLine } from './plainLine'

describe('plainLine', () => {
  it('takes the marks away and keeps the words', () => {
    expect(plainLine('Export **was left out** of `billing.Return`, see [the ticket](https://linear.app/x)')).toBe('Export was left out of billing.Return, see the ticket')
    expect(plainLine('## Question\n- keep __both__')).toBe('Question\nkeep both')
  })
  it('leaves names and numbers with stars or underscores alone', () => {
    expect(plainLine('snake_case_name, 2 * 3 * 4, a**')).toBe('snake_case_name, 2 * 3 * 4, a**')
    expect(plainLine('#14737 waits')).toBe('#14737 waits')
  })
})
