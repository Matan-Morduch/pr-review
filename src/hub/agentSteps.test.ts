import { describe, expect, it } from 'vitest'
import { reachedSteps, stepRule, stepsView } from './agentSteps'

describe('steps of an agent run', () => {
  it('reads the step lines Claude writes, wherever they sit in its text', () => {
    const reached = reachedSteps(['Looking at Linear.\n[step:ticket] ANCR-9012 created\nNow the branch.', '[step:worktree] matan/ancr-9012-narrow-dropdown', 'no step here [step:fake] inline'])
    expect(reached).toEqual({ ticket: 'ANCR-9012 created', worktree: 'matan/ancr-9012-narrow-dropdown' })
  })

  it('a running build shows what is done, what it is on now, and what comes next', () => {
    const view = stepsView('build', { ticket: 'ANCR-9012 created', worktree: 'branch' }, 'running')
    expect(view?.map((step) => [step.key, step.state])).toEqual([
      ['ticket', 'done'],
      ['worktree', 'done'],
      ['test', 'now'],
      ['code', 'next'],
      ['green', 'next'],
      ['pr', 'next'],
    ])
    expect(view?.[0].note).toBe('ANCR-9012 created')
  })

  it('a failed run marks the step it was on as failed', () => {
    expect(stepsView('research', { read: 'thread read' }, 'failed')?.map((step) => step.state)).toEqual(['done', 'failed', 'next'])
  })

  it('a finished run counts every step as done, even ones it did not mark', () => {
    expect(stepsView('research', {}, 'done')?.every((step) => step.state === 'done')).toBe(true)
  })

  it('kinds without steps have none', () => {
    expect(stepsView('devtest', {}, 'running')).toBeNull()
  })

  it('the rule tells Claude the keys in order', () => {
    expect(stepRule('fix')).toContain('worktree, test, code, green, pr')
    expect(stepRule('devtest')).toBe('')
  })
})
