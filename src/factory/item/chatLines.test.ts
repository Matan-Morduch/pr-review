import { describe, expect, it } from 'vitest'
import { STEP_LABEL } from '../../work/work'
import { splitStep } from './chatLines'

const labels = new Set(Object.values(STEP_LABEL))

describe('a step with words of yours', () => {
  it('splits the step from what you wrote', () => {
    expect(splitStep(`${STEP_LABEL['task-plan']}\n\nKeep the commits small`, labels)).toEqual({ step: STEP_LABEL['task-plan'], said: 'Keep the commits small' })
  })
  it('leaves your own message alone, also with blank lines in it', () => {
    expect(splitStep('First this.\n\nThen that.', labels)).toBeNull()
    expect(splitStep(STEP_LABEL['task-plan'], labels)).toBeNull()
  })
})
