import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { actingAs } from '../../server/actor.ts'
import { createEventLog } from '../../server/events.ts'
import { createClickCounter, prOfAddress } from '../lib/countClicks'
import type { AppEvent } from './events'
import { measuresOf, median, mergedTickets } from './measures'
import { createDoubleCheck, usageOf } from './runFacts'

const logIn = (text = '') => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'events-')), 'events.jsonl')
  if (text) writeFileSync(file, text)
  let now = Date.parse('2026-12-13T10:00:00Z')
  return { file, log: createEventLog(file, () => new Date((now += 1000))) }
}

describe('the event log', () => {
  it('appends, says who did it, and reads back after a restart', async () => {
    const { file, log } = logIn()
    await actingAs('you', () => log.append({ type: 'merge.queued', text: '#7 waits', pr: 'a/b#7' }))
    await log.append({ type: 'merge.merged', text: 'Merged #7', pr: 'a/b#7' })
    const again = createEventLog(file)
    expect((await again.select({ pr: 'a/b#7' })).map((event) => [event.by, event.text])).toEqual([['you', '#7 waits'], ['app', 'Merged #7']])
  })

  it('keeps going after a crash left half a line', async () => {
    const { file, log } = logIn('{"id":"1","at":"2026-12-13T09:00:00Z","type":"a","by":"app","text":"one"}\n{"id":"2","at":"2026')
    await log.append({ type: 'a', text: 'two' })
    expect((await createEventLog(file).all()).map((event) => event.text)).toEqual(['one', 'two'])
    expect(readFileSync(file, 'utf8')).toContain('"id":"2"')
  })

  it('hides counting events unless asked for', async () => {
    const { log } = logIn()
    await log.append({ type: 'clicks', text: '3 clicks', pr: 'a/b#7', data: { count: 3 } })
    expect(await log.select({})).toEqual([])
    expect(await log.select({ types: ['clicks'] })).toHaveLength(1)
  })

  it('undoes an event once, also when pressed twice at the same time', async () => {
    const { log } = logIn()
    const moves: string[] = []
    log.onUndo('ticket-state', async ({ ticket, from }) => {
      moves.push(`${ticket} ${from}`)
      return `${ticket} is ${from} again`
    })
    const { id } = await log.append({ type: 'ticket.moved', text: 'Moved', undo: { kind: 'ticket-state', data: { ticket: 'ANCR-1', from: 'Todo' } } })
    const results = await Promise.allSettled([log.undo(id), log.undo(id)])
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(moves).toEqual(['ANCR-1 Todo'])
    await expect(log.undo(id)).rejects.toThrow('undone already')
    expect((await log.select({}))[0].undoneAt).not.toBeNull()
  })

  it('can be undone later when the undo failed', async () => {
    const { log } = logIn()
    let fail = true
    log.onUndo('x', async () => {
      if (fail) throw new Error('Linear is down')
      return 'ok'
    })
    const { id } = await log.append({ type: 'a', text: 'a', undo: { kind: 'x', data: {} } })
    await expect(log.undo(id)).rejects.toThrow('Linear is down')
    fail = false
    await expect(log.undo(id)).resolves.toEqual({ text: 'ok' })
  })

  it('notes when something starts and stops waiting for you', async () => {
    const { log } = logIn()
    await Promise.all([log.trackBlocked([{ key: 'pr:1', title: 'One' }]), log.trackBlocked([{ key: 'pr:1', title: 'One' }])])
    await log.trackBlocked([])
    expect((await log.all()).map((event) => event.type)).toEqual(['blocked.entered', 'blocked.left'])
  })
})

describe('the measures', () => {
  const event = (type: string, at: string, over: Partial<AppEvent> = {}): AppEvent => ({ id: `${type}${at}`, at: `2026-12-${at}:00Z`, type, by: 'app', text: '', ...over })

  it('counts clicks of merged PRs, waits, cost and double runs in the period', () => {
    const events = [
      event('clicks', '01T10:00', { pr: 'a/b#1', data: { count: 10 } }),
      event('clicks', '08T10:00', { pr: 'a/b#1', data: { count: 5 } }),
      event('clicks', '08T10:01', { pr: 'a/b#2', data: { count: 99 } }),
      event('blocked.entered', '08T10:00', { data: { key: 'k' } }),
      event('blocked.left', '08T11:00', { data: { key: 'k' } }),
      event('run.finished', '08T12:00', { data: { cost: 2 } }),
      event('run.finished', '02T12:00', { data: { cost: 50 } }),
      event('run.double', '08T12:01'),
      event('merge.merged', '09T10:00', { pr: 'a/b#1' }),
    ]
    expect(measuresOf(events, '2026-12-07', '2026-12-14')).toEqual({ since: '2026-12-01T10:00:00Z', clicksPerPr: 15, mergedPrs: 1, blockedWaitMs: 3_600_000, doubleRuns: 1, runs: 1, cost: 2, costPerMergedPr: 2, demoChecks: 0, demoFailed: 0, leadMs: null, proposals: { accepted: 0, offered: 0, reopened: 0, reverted: 0 } })
  })

  it('has a median of nothing, odd and even lists', () => {
    expect([median([]), median([3, 1, 2]), median([4, 1, 2, 3])]).toEqual([null, 2, 2.5])
  })

  it('sees the same work started twice within ten minutes', () => {
    const isDouble = createDoubleCheck()
    expect([isDouble('k', 'review', 'p', 0), isDouble('k', 'review', 'p', 1000), isDouble('k', 'review', 'other', 1000), isDouble('k', 'review', 'p', 5_000_000)]).toEqual([false, true, false, false])
  })

  it('reads cost and how full the session is', () => {
    const one = usageOf({ cost: 0, context: null }, { type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: 90 } } })
    expect(usageOf(one, { type: 'result', total_cost_usd: 0.5 })).toEqual({ cost: 0.5, context: 100 })
  })
})

describe('counting clicks', () => {
  it('knows the PR of an address', () => {
    expect([prOfAddress('?pr=7'), prOfAddress('?pr=O/R%238'), prOfAddress('?project=ANCR-1')]).toEqual(['anchor-g/mono#7', 'o/r#8', null])
  })

  it('sends one number per PR', () => {
    const sent: [string, number][] = []
    const counter = createClickCounter((pr, count) => sent.push([pr, count]))
    counter.add('a')
    counter.add('a')
    counter.add('b')
    counter.flush()
    counter.flush()
    expect(sent).toEqual([['a', 2], ['b', 1]])
  })
})

describe('what the factory put out', () => {
  const at = (day: number, hour = 10) => new Date(Date.UTC(2026, 11, day, hour)).toISOString()
  const event = (type: string, day: number, data: Record<string, string | number>) => ({ id: `${type}-${day}-${JSON.stringify(data)}`, at: at(day), type, by: 'app' as const, text: '', data })
  it('counts proposals of the period and what went wrong later', () => {
    const list = [event('proposal.accepted', 8, { count: 3 }), event('proposal.accepted', 1, { count: 9 }), event('proposal.dismissed', 9, {}), event('autopilot.bad', 9, { why: 'reverted' }), event('autopilot.bad', 9, { why: 'failed-check' })]
    expect(measuresOf(list, at(7), at(14)).proposals).toEqual({ accepted: 3, offered: 4, reopened: 0, reverted: 1 })
  })
  it('takes the time from a ticket to its merge, for every merged PR once', () => {
    const pr = (number: number, mergedAt: string | null, tickets = ['AB-1']) => ({ repo: 'a/b', number, tickets, mergedAt })
    const project = { tickets: [{ id: 'AB-1', createdAt: at(1) }, { id: 'AB-2', createdAt: null }], prs: [pr(1, at(8)), pr(2, at(10)), pr(3, at(12)), pr(4, null), pr(5, at(9), ['AB-2'])] }
    const merges = mergedTickets([project, project])
    expect(merges).toHaveLength(3)
    expect(measuresOf([], at(7), at(14), merges).leadMs).toBe(9 * 24 * 60 * 60_000)
    expect(measuresOf([], at(11), at(14), merges).leadMs).toBe(11 * 24 * 60 * 60_000)
  })
})
