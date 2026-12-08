import { describe, expect, it } from 'vitest'
import { fixProgress, type FixFacts } from './fixProgress'

const facts = (change: Partial<FixFacts> = {}): FixFacts => ({
  ticket: 'ANCR-8419',
  pr: { number: 14235, state: 'merged', draft: false },
  rollout: null,
  devTests: [],
  ticketState: { name: 'In Progress', type: 'started' },
  watched: true,
  fixing: false,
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
    const progress = fixProgress(facts({ rollout: { state: 'on-demo', note: '', checks: 4 }, devTests: [{ state: 'running', fixed: null, detail: '', cases: [] }] }))
    expect(progress.steps.map((step) => step.status)).toEqual(['done', 'done', 'now', 'todo'])
    expect(progress.now).toBe('On demo; Claude is dev testing it now')
  })

  it('reports the latest dev test result in short, with its cases and the full report apart', () => {
    const rollout = { state: 'on-demo' as const, note: '', checks: 1 }
    const cases = [
      { title: 'After the price increase', passed: true, note: '$1,100 = $1,100' },
      { title: 'After the discount ends', passed: false, note: 'modal $800, hub $1,000' },
      { title: 'Before both', passed: true, note: '' },
    ]
    const failed = fixProgress(facts({ rollout, devTests: [{ state: 'done', fixed: false, detail: 'a very long report', cases }] }))
    expect(failed.now).toBe('The dev test on demo found the bug still there: 1 of 3 cases failed')
    expect(failed.steps.find((step) => step.id === 'devtest')?.note).toBe('1 of 3 cases failed')
    expect(failed.cases).toEqual(cases)
    expect(failed.report).toBe('a very long report')
    expect(failed.next).toBe('Nothing runs by itself now. Open the failed case, then start a new fix.')
    expect(fixProgress(facts({ rollout, fixing: true, devTests: [{ state: 'done', fixed: false, detail: '', cases }] })).next).toBe('Claude is writing a new fix for the failed case now. When it is merged, the app dev tests it on demo again.')
    expect(statuses({ rollout, devTests: [{ state: 'done', fixed: false, detail: '', cases: [] }, { state: 'done', fixed: true, detail: 'ok', cases: [] }] })).toEqual(['pr:done', 'demo:done', 'devtest:done', 'ticket:now'])
  })

  it('says what happens next at each step', () => {
    expect(fixProgress(facts({ pr: { number: 1, state: 'open', draft: false } })).next).toBe('Review and merge the pull request. After the merge, the app watches it until it is on demo.')
    expect(fixProgress(facts({ rollout: { state: 'waiting', note: '', checks: 1 } })).next).toBe('When it is on demo, Claude dev tests it there.')
    expect(fixProgress(facts({ watched: false })).next).toBe('Click the button to have the app watch it to demo and dev test it.')
    expect(fixProgress(facts({ rollout: { state: 'on-demo', note: '', checks: 1 }, devTests: [{ state: 'done', fixed: true, detail: '', cases: [] }], ticketState: { name: 'Ready for QA', type: 'started' } })).next).toBe('QA tests it next.')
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
