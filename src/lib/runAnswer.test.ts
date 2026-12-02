import { describe, expect, it } from 'vitest'
import { pickAnswer } from './runAnswer'

const order = 'Two things changed.\n```json\n{"sections":[]}\n```'

describe('answer of a run that had several turns', () => {
  it('takes the turn with the JSON block, wherever leftover-task turns land', () => {
    expect(pickAnswer(['', order])).toBe(order)
    expect(pickAnswer(['The build finished with no errors.', order])).toBe(order)
    expect(pickAnswer([order, 'The build finished with no errors.'])).toBe(order)
  })

  it('takes the last JSON turn when there are several', () => {
    const later = 'Again.\n```json\n{"sections":[1]}\n```'
    expect(pickAnswer([order, later])).toBe(later)
  })

  it('joins every written turn when none has a JSON block', () => {
    expect(pickAnswer(['', 'First.', '  ', 'Second.'])).toBe('First.\n\nSecond.')
    expect(pickAnswer(['', ''])).toBe('')
  })
})
