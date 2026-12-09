import { describe, expect, it } from 'vitest'
import { pickAnswer, quietAfterAnswerMs, startsBackgroundWork, QUIET_AFTER_ANSWER_MS, QUIET_WITH_BACKGROUND_MS } from './runAnswer'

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

describe('when a quiet run counts as finished', () => {
  it('knows the tools that keep working after the answer', () => {
    expect(startsBackgroundWork('Monitor', { command: 'until …' })).toBe(true)
    expect(startsBackgroundWork('Bash', { command: 'regen.sh', run_in_background: true })).toBe(true)
    expect(startsBackgroundWork('Agent', { prompt: '', run_in_background: true })).toBe(true)
    expect(startsBackgroundWork('Bash', { command: 'go build ./...' })).toBe(false)
  })

  it('waits longer than a 10-minute watcher once Claude started background work', () => {
    expect(quietAfterAnswerMs(false)).toBe(QUIET_AFTER_ANSWER_MS)
    expect(quietAfterAnswerMs(true)).toBe(QUIET_WITH_BACKGROUND_MS)
    expect(QUIET_WITH_BACKGROUND_MS).toBeGreaterThan(60 * 60_000)
  })
})
