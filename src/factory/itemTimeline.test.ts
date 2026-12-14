import { describe, expect, test } from 'vitest'
import type { HubPr } from '../hub/hub'
import type { EventRow } from './events'
import { concerns, healthOf, timelineOf } from './itemTimeline'
import { readItems } from './items'
import { EMPTY_WORLD, type World } from './itemWorld'

const REPO = 'acme/app'
const at = (hour: number) => `2026-12-13T${String(hour).padStart(2, '0')}:00:00.000Z`
const merged: HubPr = { repo: REPO, number: 1, title: 'One [AB-1]', url: '', author: 'me', state: 'merged', draft: false, baseRef: 'master', headRef: 'b', headSha: 'x', additions: 1, deletions: 0, mergedAt: at(5), tickets: ['AB-1'], parent: null, status: 'merged', detail: '', behindParent: false, hasSession: true }
const world: World = {
  ...EMPTY_WORLD,
  now: Date.parse(at(12)),
  projects: [{ ticket: 'AB-1', title: 'One', url: '', tickets: [{ id: 'AB-1', title: 'One', state: 'In Progress', stateType: 'started', url: '', prs: [1] }], prs: [merged], teamPrs: [], error: null }],
}
const event = (over: Partial<EventRow>): EventRow => ({ id: 'e1', at: at(6), type: 'autopilot', by: 'app', text: 'Moved AB-2 to Done', undoneAt: null, ...over })
const read = (events: EventRow[], log: { at: string; ticket: string; text: string }[] = []) => {
  const view = readItems(world).detail('feature:AB-1')
  if (!view) throw new Error('no item')
  return timelineOf(world, view, events, log)
}

describe('timeline', () => {
  test('the whole answer of a job can be read, also long after it left Activity', () => {
    const job = { id: 'j1', ticket: 'AB-1', kind: 'done-report' as const, subject: 'AB-1', input: {}, state: 'done' as const, by: 'you' as const, createdAt: at(1), startedAt: at(1), finishedAt: at(2), result: null, answer: 'Two bugs are open.', seen: true }
    const rows = (over: object) => {
      const with_ = { ...world, jobs: [{ ...job, ...over }] }
      const view = readItems(with_).detail('feature:AB-1')
      return view ? timelineOf(with_, view, [], []) : []
    }
    expect(rows({}).find((row) => row.id === 'job:j1')?.read).toBe('j1')
    expect(rows({ state: 'running', finishedAt: null, answer: null }).find((row) => row.id === 'job:j1')?.read).toBeUndefined()
  })

  test('newest first, with the undo of a ticket move', () => {
    const rows = read([event({ ticket: 'AB-1', undo: { kind: 'ticket-state', data: {} } })])
    expect(rows.map((row) => row.text)).toEqual(['Moved AB-2 to Done', '#1 merged', 'Tracked from 1 PR'])
    expect(rows[0].undo).toBe('e1')
  })

  test('a line that is in the old log and in the event log shows once', () => {
    const line = { at: at(7), ticket: 'AB-1', text: 'Merged #1' }
    expect(read([event({ ...line, at: at(7) })], [line]).filter((row) => /merged/i.test(row.text))).toHaveLength(1)
    expect(read([], [line]).map((row) => row.text)).toContain('Merged #1')
  })

  test('the same thing told twice shows once, with its button', () => {
    const link = { ticket: 'AB-1', text: 'Created AB-5' }
    const rows = read([event(link), event({ ...link, id: 'e2', url: 'https://l/AB-5' })]).filter((row) => row.text === 'Created AB-5')
    expect(rows).toHaveLength(1)
    expect(rows[0].action).toBeDefined()
  })

  test('other projects stay out', () => {
    expect(read([event({ ticket: 'AB-7' }), event({ id: 'e2', pr: `${REPO}#99` })]).map((row) => row.text)).toEqual(['#1 merged', 'Tracked from 1 PR'])
  })

  test('a bug takes only the lines of its project that name it', () => {
    const mine = concerns({ id: 'bug:AB-9', aliases: [], kind: 'bug', ticket: 'AB-9', project: 'AB-1', workId: null }, new Set())
    expect(mine({ ticket: 'AB-1', text: 'New bug ticket AB-9: rounding' })).toBe(true)
    expect(mine({ ticket: 'AB-1', text: 'New bug ticket AB-91: other' })).toBe(false)
  })
})

describe('session health', () => {
  const run = (session: string, context: number | null, hour: number) => ({ type: 'run.finished', at: at(hour), data: { session, context } })
  test('the last run of the session says how full it is', () => {
    expect(healthOf([run('s', 20_000, 1), run('other', 190_000, 2), run('s', 82_000, 3)], 's', null)).toEqual({ percent: 41, since: at(1), full: false })
    expect(healthOf([run('s', 150_000, 1)], 's', null)?.full).toBe(true)
    expect(healthOf([], 's', at(2))).toEqual({ percent: null, since: at(2), full: false })
    expect(healthOf([], null, null)).toBeNull()
  })
})
