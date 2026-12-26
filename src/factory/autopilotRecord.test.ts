import { describe, expect, it } from 'vitest'
import { AUTOPILOT_BAD, AUTOPILOT_RUN, countToday, PROPOSAL_ACCEPTED, PROPOSAL_DISMISSED, recordOf } from './autopilotRecord'
import type { AppEvent } from './events'
import { missedText, missedTimers, type WatchedTimer } from './watchdog'

const NOW = new Date(2026, 11, 13, 14).getTime()
let made = 0
const event = (type: string, data: AppEvent['data'] = {}, minutesAgo = 5): AppEvent => ({ id: `e${(made += 1)}`, at: new Date(NOW - minutesAgo * 60_000).toISOString(), by: 'app', type, text: '', data: { project: 'ANCR-1', action: 'fix', ...data } })

describe('recordOf', () => {
  it('says how a row did, and offers more trust after twenty good runs', () => {
    const good = [event(PROPOSAL_ACCEPTED, { count: 21 }), event(PROPOSAL_ACCEPTED, { count: 3 })]
    expect(recordOf(good, 'ANCR-1', 'fix', 'ask')).toMatchObject({ text: '24 of 24 accepted, none reopened or reverted', canPromote: true })
    expect(recordOf(good, 'ANCR-1', 'fix', 'self')?.canPromote).toBe(false)
    expect(recordOf(good, 'ANCR-2', 'fix', 'ask')).toBeNull()
    expect(recordOf([good[1]], 'ANCR-1', 'fix', 'ask')?.canPromote).toBe(false)
    expect(recordOf(good.map((entry) => ({ ...entry, data: { ...entry.data, action: 'run-command' } })), 'ANCR-1', 'run-command', 'ask')?.canPromote).toBe(false)
  })

  it('counts what went wrong against it', () => {
    const record = recordOf([event(PROPOSAL_ACCEPTED, { count: 22 }), event(PROPOSAL_DISMISSED), event(AUTOPILOT_BAD, { why: 'failed-check' }), event(AUTOPILOT_BAD, { why: 'reopened' })], 'ANCR-1', 'fix', 'ask')
    expect(record).toMatchObject({ text: '22 of 23 accepted, 1 reopened, 1 failed on demo', canPromote: false })
  })

  it('counts a move you undid', () => {
    const moved = event('ticket.moved', { action: 'move' })
    expect(recordOf([event(AUTOPILOT_RUN, { action: 'move' }), moved, event('undone', { of: moved.id })], 'ANCR-1', 'move', 'self')?.text).toBe('ran 1 time by itself, 1 undone by you')
  })

  it('says what you accepted apart from what ran by itself', () => {
    const runs = [event(PROPOSAL_ACCEPTED, { action: 'check-demo' }), event(AUTOPILOT_RUN, { action: 'check-demo' }), event(AUTOPILOT_RUN, { action: 'check-demo' })]
    expect(recordOf(runs, 'ANCR-1', 'check-demo', 'self')?.text).toBe('1 of 1 accepted, ran 2 times by itself')
  })
})

it('countToday counts only what Autopilot started, and only today', () => {
  const events = [
    event(AUTOPILOT_RUN, { run: 'job:1' }),
    event(AUTOPILOT_RUN, { run: 'job:2', counts: false }),
    event(AUTOPILOT_RUN, { run: 'job:0' }, 20 * 60),
    event('run.finished', { key: 'job:1', cost: 2 }),
    event('run.finished', { key: 'rollout:a', cost: 1 }),
    event('run.finished', { key: 'anchor-g/mono#1', cost: 10 }),
    event('run.finished', { key: 'job:0', cost: 7 }, 20 * 60),
  ]
  expect(countToday(events, NOW)).toEqual({ runs: 1, cost: 3, costAll: 13 })
})

it('countToday takes the cost of the run Autopilot started, not of what you say later in the same session', () => {
  const events = [
    event('run.finished', { key: 'work:w-1', cost: 5 }),
    event(AUTOPILOT_RUN, { run: 'work:w-1' }),
    event('run.finished', { key: 'work:w-1', cost: 2 }),
    event('run.finished', { key: 'work:w-1', cost: 9 }),
  ]
  expect(countToday(events, NOW)).toEqual({ runs: 1, cost: 2, costAll: 16 })
})

it('countToday counts only what a resumed session spent in this run, since Claude reports the whole session so far', () => {
  const events = [
    event('run.finished', { key: 'work:w-1', session: 's-1', cost: 19.4 }, 25 * 60),
    event('run.finished', { key: 'work:w-1', session: 's-1', cost: 0 }, 60),
    event(AUTOPILOT_RUN, { run: 'work:w-1' }),
    event('run.finished', { key: 'work:w-1', session: 's-1', cost: 27.4 }),
  ]
  const today = countToday(events, NOW)
  expect(today.cost).toBeCloseTo(8)
  expect(today.costAll).toBeCloseTo(8)
})

describe('missedTimers', () => {
  const timer = (over: Partial<WatchedTimer> = {}): WatchedTimer => ({ name: 'jobs', label: 'Jobs', everyMs: 60_000, running: true, startedAt: new Date(NOW - 3600_000).toISOString(), lastAt: new Date(NOW - 30_000).toISOString(), busySince: null, ...over })
  const ago = (ms: number) => new Date(NOW - ms).toISOString()

  it.each([
    ['ticks', timer(), 0],
    ['stopped ticking', timer({ lastAt: ago(4.5 * 60_000) }), 4],
    ['hangs inside a tick while the clock goes on', timer({ busySince: ago(10 * 60_000) }), 10],
    ['is switched off', timer({ running: false, lastAt: ago(3600_000) }), 0],
    ['is fast and only slow for a minute', timer({ everyMs: 10_000, lastAt: ago(60_000) }), 0],
    ['never ticked yet, but just started', timer({ startedAt: ago(1000), lastAt: null }), 0],
  ])('%s', (_name, given, missed) => expect(missedTimers([given], NOW)[0]?.missed ?? 0).toBe(missed))

  it('says it in words', () => expect(missedText(missedTimers([timer({ lastAt: ago(3 * 60_000) })], NOW)[0])).toBe('This work of the app stopped: Jobs'))
})
