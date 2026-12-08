import { describe, expect, it } from 'vitest'
import { fixProgress, type FixFacts } from './fixProgress'

const facts = (change: Partial<FixFacts> = {}): FixFacts => ({
  ticket: 'ANCR-8419',
  pr: { number: 14235, state: 'merged', draft: false },
  rollout: null,
  devTests: [],
  ticketState: { name: 'In Progress', type: 'started' },
  watched: true,
  ...change,
})

const statuses = (change: Partial<FixFacts>) => fixProgress(facts(change)).steps.map((step) => `${step.id}:${step.status}`)

describe('where an alert fix is', () => {
  it('is in review while the pull request is open', () => {
    expect(statuses({ pr: { number: 1, state: 'open', draft: true } })).toEqual(['pr:now', 'demo:todo', 'devtest:todo', 'ticket:todo'])
    expect(fixProgress(facts({ pr: { number: 1, state: 'open', draft: true } })).now).toBe('Draft pull request #1, not merged yet')
  })

  it('says nobody watches it when automatic is off for the project', () => {
    const progress = fixProgress(facts({ watched: false }))
    expect(progress.steps.map((step) => step.status)).toEqual(['done', 'problem', 'todo', 'todo'])
    expect(progress.now).toBe('Merged, but the app is not watching it: automatic is off for ANCR-8419')
    expect(progress.canWatch).toBe(true)
  })

  it('waits for demo while the rollout is not there yet', () => {
    const progress = fixProgress(facts({ rollout: { state: 'waiting', note: 'not on demo yet', checks: 2 } }))
    expect(progress.steps.map((step) => step.status)).toEqual(['done', 'now', 'todo', 'todo'])
    expect(progress.now).toBe('Merged, waiting for it to reach demo (checked 2 times)')
  })

  it('shows a rollout the app could not confirm as a problem', () => {
    expect(statuses({ rollout: { state: 'blocked', note: 'could not check', checks: 3 } })).toEqual(['pr:done', 'demo:problem', 'devtest:todo', 'ticket:todo'])
  })

  it('is dev testing on demo while a dev test runs', () => {
    const progress = fixProgress(facts({ rollout: { state: 'on-demo', note: '', checks: 4 }, devTests: [{ state: 'running', fixed: null, detail: '' }] }))
    expect(progress.steps.map((step) => step.status)).toEqual(['done', 'done', 'now', 'todo'])
    expect(progress.now).toBe('On demo; Claude is dev testing it now')
  })

  it('reports the latest dev test result', () => {
    const rollout = { state: 'on-demo' as const, note: '', checks: 1 }
    expect(fixProgress(facts({ rollout, devTests: [{ state: 'done', fixed: false, detail: 'still $0' }] })).now).toBe('Dev test on demo failed: still $0')
    expect(statuses({ rollout, devTests: [{ state: 'done', fixed: false, detail: '' }, { state: 'done', fixed: true, detail: 'ok' }] })).toEqual(['pr:done', 'demo:done', 'devtest:done', 'ticket:now'])
  })

  it('is done when the ticket is closed, and with QA in a QA state', () => {
    expect(fixProgress(facts({ ticketState: { name: 'Ready for QA', type: 'started' } })).now).toBe('With QA: ANCR-8419 is Ready for QA')
    const done = fixProgress(facts({ ticketState: { name: 'Done', type: 'completed' } }))
    expect(done.steps.map((step) => step.status)).toEqual(['done', 'done', 'done', 'done'])
    expect(done.now).toBe('Done: ANCR-8419 is Done')
  })

  it('has nothing to track before there is a pull request', () => {
    expect(fixProgress(facts({ pr: null })).now).toBe('No pull request yet')
  })
})
