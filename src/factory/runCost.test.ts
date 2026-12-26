import { describe, expect, it } from 'vitest'
import { projectCosts } from './activity/costsByProject'
import { countToday } from './autopilotRecord'
import type { AppEvent } from './events'
import { measuresOf } from './measures'
import { placesOf } from './projectOf'
import { aboutRun, costRows, runCosts } from './runCost'
import { usageOf } from './runFacts'

const at = (day: number, hour = 10) => new Date(Date.UTC(2026, 11, day, hour)).toISOString()
const run = (when: string, data: NonNullable<AppEvent['data']>): AppEvent => ({ id: when, at: when, type: 'run.finished', by: 'app', text: '', data })
const costs = (events: AppEvent[]) => [...runCosts(events).values()].map((cost) => Number(cost.toFixed(2)))
// As Claude answers `claude -p --output-format stream-json`: the total is of the session, the usage since the last answer is of this run.
const answer = (total: number, ...since: number[]) => ({ type: 'result', total_cost_usd: total, model_usage_since_last_result: Object.fromEntries(since.map((costUSD, model) => [`model-${model}`, { costUSD }])) })

describe('what a run cost', () => {
  it('is what Claude says it added, over every model it used and every answer it gave', () => {
    const nothing = { cost: 0, context: null }
    expect(usageOf(nothing, answer(197.89, 2, 0.08))).toEqual({ cost: 197.89, context: null, added: 2.08 })
    expect(usageOf(usageOf(nothing, answer(4.5, 4.5)), answer(4.75, 0.25))).toMatchObject({ cost: 4.75, added: 4.75 })
    expect(usageOf(nothing, answer(3))).toMatchObject({ added: 0 })
  })
  it('stays unknown with a Claude that does not say it', () => {
    expect(usageOf({ cost: 0, context: null }, { type: 'result', total_cost_usd: 3 })).toEqual({ cost: 3, context: null })
  })
  it('one conversation of four runs that cost $12.88 is $12.88, not $25.91', () => {
    const totals = [3.09, 3.88, 6.06, 12.88]
    expect(costs(totals.map((cost, index) => run(at(8, index), { session: 'a', cost })))).toEqual([3.09, 0.79, 2.18, 6.82])
  })
  it('keeps two sessions that take turns apart', () => {
    expect(costs([run(at(1), { session: 'a', cost: 5 }), run(at(2), { session: 'b', cost: 1 }), run(at(3), { session: 'a', cost: 6 }), run(at(4), { session: 'b', cost: 3 })])).toEqual([5, 1, 1, 2])
  })
  it('a run that broke off costs nothing, and the next one goes on from the total before it', () => {
    expect(costs([run(at(1), { session: 'a', cost: 5 }), run(at(2), { session: 'a', cost: 0 }), run(at(3), { session: 'a', cost: 7 })])).toEqual([5, 0, 2])
  })
  it('a copy of a session, or one that worked in a terminal before, counts only its own run', () => {
    expect(costs([run(at(1), { session: 'copy', cost: 21.38, added: 0.09 })])).toEqual([0.09])
  })
  it('goes from old lines to new ones in the same session', () => {
    expect(costs([run(at(1), { session: 'a', cost: 5 }), run(at(2), { session: 'a', cost: 8, added: 3 }), run(at(3), { session: 'a', cost: 9, added: null })])).toEqual([5, 3, 1])
  })
  it('a run without a session counts in full, and one without a cost not at all', () => {
    expect(costs([run(at(1), { cost: 2 }), run(at(2), { cost: 2 }), run(at(3), { session: 'a' })])).toEqual([2, 2])
  })
})

describe('every sum', () => {
  const log = [run(at(3), { key: 'a/b#1', session: 'a', cost: 100 }), run(at(8), { key: 'a/b#1', session: 'a', cost: 101 }), run(at(9), { key: 'a/b#1', session: 'a', cost: 103 })]

  it('of the week leaves out what the session spent before it', () => {
    expect(measuresOf(log, at(7), at(14)).cost).toBe(3)
    expect(measuresOf(log, at(1), at(7)).cost).toBe(100)
  })
  it('of the day leaves out what the session spent before it', () => {
    expect(countToday(log, Date.parse(at(9, 12))).costAll).toBe(2)
  })
})

describe('cost per project', () => {
  const ticketOf = { job: (id: string) => ({ j1: 'AB-2', j2: 'standalone' })[id], work: (id: string) => ({ 'w-1': 'ab-1', 'w-2': null })[id] }
  const about = (key: string) => aboutRun(key, ticketOf)

  it.each([
    ['a/b#7', { ticket: null, pr: 'a/b#7' }],
    ['btw:pr:a/b#7', { ticket: null, pr: 'a/b#7' }],
    ['job:j1', { ticket: 'AB-2', pr: null }],
    ['btw:job:j1', { ticket: 'AB-2', pr: null }],
    ['work-team:w-1', { ticket: 'AB-1', pr: null }],
    ['orchestrator:ab-1', { ticket: 'AB-1', pr: null }],
    ['job:j2', { ticket: null, pr: null }],
    ['job:gone', { ticket: null, pr: null }],
    ['work:w-2', { ticket: null, pr: null }],
    ['work-alerts', { ticket: null, pr: null }],
  ])('%s', (key, expected) => expect(about(key)).toEqual(expected))

  it('uses the ticket in the log for a job that is no longer kept', () => {
    const log = [{ ...run(at(9), { key: 'job:gone', session: 's', cost: 4 }), ticket: 'AB-2' }]
    expect(costRows(log, { before: at(1), from: at(7), to: at(14) }, about)).toEqual([{ ticket: 'AB-2', pr: null, runs: 1, cost: 4, lastWeek: 0 }])
  })

  it('puts sub-tickets and pull requests under their project, the most expensive first and no project last', () => {
    const log = [
      run(at(2), { key: 'a/b#7', session: 'pr', cost: 10 }),
      run(at(8), { key: 'a/b#7', session: 'pr', cost: 11 }),
      run(at(9), { key: 'job:j1', session: 'job', cost: 2 }),
      run(at(9), { key: 'orchestrator:AB-9', session: 'lead', cost: 5 }),
      run(at(9), { key: 'work-alerts', session: 'alerts', cost: 50 }),
    ]
    const rows = costRows(log, { before: at(1), from: at(7), to: at(14) }, about)
    const project = { ticket: 'AB-1', title: 'Invoices', tickets: [{ id: 'AB-1', title: 'Invoices' }, { id: 'AB-2', title: 'Return' }], prs: [{ repo: 'a/b', number: 7, title: 'Return', tickets: ['AB-2'] }] } as unknown as Parameters<typeof placesOf>[0][number]
    expect(projectCosts(rows, placesOf([project]))).toEqual([
      { project: { id: 'AB-9', name: '' }, runs: 1, cost: 5, lastWeek: 0 },
      { project: { id: 'AB-1', name: 'Invoices' }, runs: 2, cost: 3, lastWeek: 10 },
      { project: null, runs: 1, cost: 50, lastWeek: 0 },
    ])
  })
})
