import { describe, expect, it } from 'vitest'
import { fixAttempts, type FixAttemptJob, fixOverview, fixProgress, type FixFacts, retryOf } from './fixProgress'

const facts = (change: Partial<FixFacts> = {}): FixFacts => ({
  ticket: 'ANCR-8419',
  pr: { number: 14235, state: 'merged', draft: false, url: 'https://github.com/o/r/pull/14235' },
  rollout: null,
  devTests: [],
  ticketState: { name: 'In Progress', type: 'started' },
  watched: true,
  retry: 'none',
  earlier: null,
  ...change,
})

const statuses = (change: Partial<FixFacts>) => fixProgress(facts(change)).steps.map((step) => `${step.id}:${step.status}`)

describe('where an alert fix is', () => {
  it('is in review while the pull request is open', () => {
    expect(statuses({ pr: { number: 1, state: 'open', draft: true, url: '' } })).toEqual(['pr:now', 'demo:todo', 'devtest:todo', 'ticket:todo'])
    const progress = fixProgress(facts({ pr: { number: 1, state: 'open', draft: true, url: '' } }))
    expect(progress.now).toBe('Review and merge #1')
    expect(progress.turn).toBe('you')
    expect(progress.steps[0].note).toBe('#1 draft, not merged')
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
    expect(progress.turn).toBe('app')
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
    expect(failed.next).toBe('Nothing runs by itself now. Start a new fix: Claude gets the failed case and opens a new pull request.')
    expect(failed.canRefix).toBe(true)
    const running = fixProgress(facts({ rollout, retry: 'running', devTests: [{ state: 'done', fixed: false, detail: '', cases }] }))
    expect(running.next).toBe('Claude is writing a new fix for the failed case now. When it opens the pull request, it shows here; after you merge it, the app dev tests it on demo again.')
    expect(running.canRefix).toBe(false)
    expect(running.turn).toBe('app')
    expect(running.now).toBe('Claude is writing a new fix')
    expect(failed.turn).toBe('you')
    expect(fixProgress(facts({ rollout, retry: 'stopped', devTests: [{ state: 'done', fixed: false, detail: '', cases }] })).canRefix).toBe(true)
    expect(statuses({ rollout, devTests: [{ state: 'done', fixed: false, detail: '', cases: [] }, { state: 'done', fixed: true, detail: 'ok', cases: [] }] })).toEqual(['pr:done', 'demo:done', 'devtest:done', 'ticket:now'])
  })

  it('says what happens next at each step', () => {
    expect(fixProgress(facts({ pr: { number: 1, state: 'open', draft: false, url: '' } })).next).toBe('After you merge it, the app watches it until it is on demo, then Claude dev tests it there.')
    expect(fixProgress(facts({ rollout: { state: 'waiting', note: '', checks: 1 } })).next).toBe('When it is on demo, Claude dev tests it there.')
    expect(fixProgress(facts({ watched: false })).next).toBe('Click the button to have the app watch it to demo and dev test it.')
    expect(fixProgress(facts({ rollout: { state: 'on-demo', note: '', checks: 1 }, devTests: [{ state: 'done', fixed: true, detail: '', cases: [] }], ticketState: { name: 'Ready for QA', type: 'started' } })).next).toBe('QA tests it next.')
  })

  it('is done when the ticket is closed, and with QA in a QA state', () => {
    expect(fixProgress(facts({ ticketState: { name: 'Ready for QA', type: 'started' } })).now).toBe('With QA: ANCR-8419 is Ready for QA')
    const done = fixProgress(facts({ ticketState: { name: 'Done', type: 'completed' } }))
    expect(done.steps.map((step) => step.status)).toEqual(['done', 'done', 'done', 'done'])
    expect(done.now).toBe('Done: ANCR-8419 is Done')
    expect(done.turn).toBe('done')
  })

  it('has nothing to track before there is a pull request', () => {
    expect(fixProgress(facts({ pr: null })).now).toBe('No pull request yet')
  })

  it('follows the new fix when the first one failed its dev test, and keeps the failed cases in view', () => {
    const cases = [
      { title: 'After the discount ends', passed: false, note: '' },
      { title: 'Before both', passed: true, note: '' },
    ]
    const progress = fixProgress(facts({ pr: { number: 14322, state: 'open', draft: true, url: 'u' }, earlier: { number: 14235, cases, report: 'long' } }))
    expect(progress.earlier).toBe('Why a new fix: #14235 did not fix it on demo: 1 of 2 cases failed')
    expect(progress.now).toBe('Review and merge #14322')
    expect(progress.cases).toEqual([])
    expect(progress.history).toEqual({ number: 14235, cases, report: 'long' })
    expect(progress.canRefix).toBe(false)
  })
})

describe('which pull request a fix is on now', () => {
  const job = (change: Partial<FixAttemptJob>): FixAttemptJob => ({ kind: 'verify', state: 'done', createdAt: '2026-12-08T18:00:00Z', input: {}, result: null, ...change })
  const failedTest = job({ input: { pr: '14235' }, result: { fixed: false } })

  it('moves to the pull request the fix job opened after a failed dev test', () => {
    const refix = job({ kind: 'fix', createdAt: '2026-12-08T18:30:00Z', result: { prUrl: 'https://github.com/o/r/pull/14322' } })
    expect(fixAttempts(14235, [failedTest, refix])).toEqual([14235, 14322])
    expect(fixAttempts(14235, [job({ input: { pr: '14235' }, result: { fixed: true } }), refix])).toEqual([14235])
  })

  it('ignores fix jobs from before the failed dev test', () => {
    expect(fixAttempts(14235, [job({ kind: 'fix', createdAt: '2026-12-08T17:00:00Z', result: { prUrl: 'https://github.com/o/r/pull/1' } }), failedTest])).toEqual([14235])
  })

  it('tells whether a new fix runs or stopped without a pull request', () => {
    expect(retryOf(14235, [failedTest])).toBe('none')
    expect(retryOf(14235, [failedTest, job({ kind: 'fix', state: 'running', createdAt: '2026-12-08T18:30:00Z' })])).toBe('running')
    expect(retryOf(14235, [failedTest, job({ kind: 'fix', state: 'failed', createdAt: '2026-12-08T18:30:00Z' })])).toBe('stopped')
  })
})

describe('a fix with more than one pull request', () => {
  const row = (number: number, change: Partial<FixFacts>, replacedBy: number | null = null) => ({ number, url: '', title: '', summary: '', replacedBy, facts: facts({ pr: { number, state: 'merged', draft: false, url: '' }, ...change }) })
  const onDemoFailed = { rollout: { state: 'on-demo' as const, note: '', checks: 1 }, devTests: [{ state: 'done' as const, fixed: false, detail: '', cases: [] }] }

  it('lists them newest first and leads with the one waiting on you', () => {
    const overview = fixOverview([row(14235, onDemoFailed, 14322), row(14322, { pr: { number: 14322, state: 'open', draft: false, url: '' } }), row(14400, { rollout: { state: 'waiting', note: '', checks: 0 } })])
    expect(overview.rows.map((entry) => entry.number)).toEqual([14400, 14322, 14235])
    expect(overview.main?.number).toBe(14322)
  })

  it('never leads with a replaced or closed pull request', () => {
    const overview = fixOverview([row(14235, onDemoFailed, 14322), row(14322, { rollout: { state: 'waiting', note: '', checks: 0 } }), row(14300, { pr: { number: 14300, state: 'closed', draft: false, url: '' } })])
    expect(overview.main?.number).toBe(14322)
    expect(overview.main?.progress.turn).toBe('app')
  })
})

describe('a fix in the merge queue', () => {
  const open = { pr: { number: 14322, state: 'open' as const, draft: false, url: '' } }
  it('is on the app while the queue waits for checks', () => {
    const progress = fixProgress(facts({ ...open, queue: { stopped: false, note: 'GitHub is still working out whether it can merge' } }))
    expect(progress.turn).toBe('app')
    expect(progress.now).toBe('#14322 is in the merge queue: GitHub is still working out whether it can merge')
    expect(progress.steps[0]).toMatchObject({ status: 'now', note: '#14322 in the merge queue' })
    expect(progress.next).toBe('The app merges it when the checks pass, then watches it until it is on demo, and Claude dev tests it there.')
  })
  it('is on you when the queue stopped', () => {
    const progress = fixProgress(facts({ ...open, queue: { stopped: true, note: 'a check failed' } }))
    expect(progress.turn).toBe('you')
    expect(progress.steps[0].status).toBe('problem')
  })
})

describe('a fix for a CS escalation', () => {
  const escalation = (change: Partial<FixFacts>) => fixProgress(facts({ escalation: true, rollout: { state: 'on-demo', note: 'on demo', checks: 1 }, ...change }))
  const passed = { state: 'done' as const, fixed: true, detail: 'works', cases: [] }

  it('never promises Ready for QA while the dev test runs', () => {
    expect(escalation({ devTests: [{ ...passed, state: 'running', fixed: null }] }).next).toBe('The dev test only adds a comment: a CS escalation stays In Progress until you move it to Done.')
  })

  it('tells you to move it to Done yourself after the dev test', () => {
    expect(escalation({ devTests: [passed] }).next).toBe('Move ANCR-8419 to Done when all its work is done. A CS escalation never goes to Ready for QA.')
  })

  it('names the last step Done, not QA', () => {
    expect(escalation({}).steps.at(-1)?.label).toBe('Done')
    expect(fixProgress(facts({})).steps.at(-1)?.label).toBe('QA / done')
  })
})
