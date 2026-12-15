import { describe, expect, it } from 'vitest'
import { reachedSteps, stepRule, stepsView } from './agentSteps'

const states = (view: ReturnType<typeof stepsView>) => view?.map((step) => [step.key, step.state])

describe('steps of an agent run', () => {
  it('follows a dev test as plan, Playwright on demo, report; a CI line of an older prompt means the plan is behind it', () => {
    expect(states(stepsView('devtest', {}, 'running'))).toEqual([['plan', 'now'], ['playwright', 'next'], ['report', 'next']])
    expect(states(stepsView('devtest', { ci: 'run 1 of 3: failed at login' }, 'running'))).toEqual([['plan', 'done'], ['playwright', 'now'], ['report', 'next']])
    expect(states(stepsView('devtest', { plan: '9 cases', playwright: 'green in CI' }, 'running'))).toEqual([['plan', 'done'], ['playwright', 'done'], ['report', 'now']])
    expect(stepsView('devtest', {}, 'running')?.map((step) => step.label)).toEqual(['Plan', 'Playwright on demo', 'Report'])
    expect(stepRule('devtest')).toContain('The keys, in this order: plan, playwright, report.')
  })

  it('reads the step lines Claude writes, wherever they sit in its text', () => {
    const reached = reachedSteps(['Looking at Linear.\n[step:ticket] ANCR-9012 created\nNow the code.', '[step:work] tests green', 'no step here [step:fake] inline'])
    expect(reached).toEqual({ ticket: 'ANCR-9012 created', work: 'tests green' })
  })

  it('a build has four stages: ticket, work on the PR, polish, draft PR', () => {
    expect(states(stepsView('build', { ticket: 'ANCR-9012' }, 'running'))).toEqual([
      ['ticket', 'done'],
      ['work', 'now'],
      ['polish', 'next'],
      ['pr', 'next'],
    ])
  })

  it('reads the older, finer step lines as work on the PR', () => {
    expect(states(stepsView('build', { ticket: 'ANCR-1', worktree: 'b', test: 't', code: 'c', green: 'g' }, 'running'))).toEqual([
      ['ticket', 'done'],
      ['work', 'done'],
      ['polish', 'now'],
      ['pr', 'next'],
    ])
  })

  it('a polish that did not run shows as skipped once the PR is there', () => {
    expect(states(stepsView('build', { ticket: 'ANCR-1', work: 'w', pr: '#14023' }, 'done'))).toEqual([
      ['ticket', 'done'],
      ['work', 'done'],
      ['polish', 'skipped'],
      ['pr', 'done'],
    ])
  })

  it('rework on the PR goes back to working on it; the PR waits for the next push', () => {
    expect(states(stepsView('build', { ticket: 'ANCR-1', work: 'w', polish: 'p', pr: '#14023' }, 'running', true))).toEqual([
      ['ticket', 'done'],
      ['work', 'now'],
      ['polish', 'done'],
      ['pr', 'next'],
    ])
  })

  it('a failed run marks the stage it was on as failed', () => {
    expect(states(stepsView('research', { read: 'thread read' }, 'failed'))).toEqual([
      ['read', 'done'],
      ['code', 'failed'],
      ['write', 'next'],
    ])
  })

  it('a finished run with no step lines counts every stage done, polish skipped', () => {
    expect(states(stepsView('fix', {}, 'done'))).toEqual([
      ['work', 'done'],
      ['polish', 'skipped'],
      ['pr', 'done'],
    ])
  })

  it('kinds without steps have none', () => {
    expect(stepsView('investigate', {}, 'running')).toBeNull()
  })

  it('the rule names the keys and runs the polish only the first time', () => {
    expect(stepRule('build')).toContain('ticket, work, polish, pr')
    expect(stepRule('build')).toContain('polishing-a-branch')
    expect(stepRule('investigate')).toBe('')
  })
})

describe('links on the stages', () => {
  it('the ticket stage links to Linear and the PR stage to the PR in the app', async () => {
    const { withStepLinks } = await import('./agentSteps')
    const steps = stepsView('build', { ticket: 'ANCR-9012 created', work: 'w', pr: 'opened #14023' }, 'done') ?? []
    const linked = withStepLinks(steps, 'https://linear.app/anchor20/issue/', 'anchor-g/mono')
    expect(linked.find((step) => step.key === 'ticket')?.href).toBe('https://linear.app/anchor20/issue/ANCR-9012')
    expect(linked.find((step) => step.key === 'pr')?.href).toBe('?pr=anchor-g%2Fmono%2314023')
    expect(linked.find((step) => step.key === 'work')?.href).toBeUndefined()
  })
})

describe('rework of a job that never wrote step lines', () => {
  it('counts the stages before the work as done and the unknown polish as skipped', () => {
    expect(states(stepsView('build', {}, 'running', true))).toEqual([
      ['ticket', 'done'],
      ['work', 'now'],
      ['polish', 'skipped'],
      ['pr', 'next'],
    ])
  })
})

describe('stages read from the final answer', () => {
  it('takes the ticket and the PR number from the result when the lines are missing', async () => {
    const { reachedFromResult } = await import('./agentSteps')
    expect(reachedFromResult({ ticket: 'ANCR-8986', prUrl: 'https://github.com/anchor-g/mono/pull/14023' })).toEqual({ ticket: 'ANCR-8986', pr: '#14023' })
    expect(reachedFromResult(null)).toEqual({})
  })
})

describe('step lines of a task plan', () => {
  it('reads plan step ids with digits', () => {
    expect(reachedSteps(['[step:s2] Done: assigned\n[step:s10] last'])).toEqual({ s2: 'Done: assigned', s10: 'last' })
  })
})
