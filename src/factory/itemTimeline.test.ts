import { describe, expect, test } from 'vitest'
import type { HubPr } from '../hub/hub'
import type { EventRow } from './events'
import { concerns, foldRepeats, healthOf, type TimelineRow, timelineOf } from './itemTimeline'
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
    expect(rows.map((row) => row.text)).toEqual(['Moved AB-2 to Done', '#1 merged', 'Added from 1 PR'])
    expect(rows[0].undo).toBe('e1')
  })

  test('a line that names only a number says what it is, and a failed run is not shown as done', () => {
    const rows = read([event({ pr: `${REPO}#1`, text: 'Sent your review of #1' }), event({ id: 'e2', at: at(8), type: 'job.failed', ticket: 'AB-1', text: 'Test on demo: failed' })])
    expect(rows.find((row) => row.text === 'Sent your review of #1')?.detail).toBe('One')
    expect(rows.find((row) => row.text === 'Test on demo: failed')?.tone).toBe('stopped')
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
    expect(read([event({ ticket: 'AB-7' }), event({ id: 'e2', pr: `${REPO}#99` })]).map((row) => row.text)).toEqual(['#1 merged', 'Added from 1 PR'])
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

describe('the same thing again and again', () => {
  const row = (id: string, text: string, over: Partial<TimelineRow> = {}): TimelineRow => ({ id, at: at(1), tone: 'done', text, by: 'app', ...over })
  test('is one line that counts, with the latest answer', () => {
    const rows = [row('1', 'Check'), row('2', 'Check'), row('3', 'Check'), row('4', 'Merged'), row('5', 'Check')]
    expect(foldRepeats(rows).map((folded) => [folded.row.id, folded.times])).toEqual([['1', 3], ['4', 1], ['5', 1]])
  })
  test('never hides a run that works now, or an Undo', () => {
    expect(foldRepeats([row('1', 'Check', { tone: 'moving' }), row('2', 'Check')])).toHaveLength(2)
    expect(foldRepeats([row('1', 'Moved'), row('2', 'Moved', { undo: 'e' })])).toHaveLength(2)
  })
  test('a check that could not tell is not shown as done', () => {
    const job = { id: 'j1', ticket: 'AB-1', kind: 'verify' as const, subject: '#1', input: { bugs: 'AB-9', pr: '1' }, state: 'done' as const, by: 'app' as const, createdAt: at(1), startedAt: at(1), finishedAt: at(2), result: { fixed: null, detail: 'Demo was busy.' }, answer: 'x', seen: true }
    const bug = { id: 'AB-9', title: 'Wrong', state: 'In Progress', stateType: 'started', url: '', prs: [1], bug: true, parent: 'AB-1' }
    const with_ = { ...world, projects: [{ ...world.projects[0], tickets: [...world.projects[0].tickets, bug] }], jobs: [job] }
    const view = readItems(with_).detail('bug:AB-9')
    expect(view && timelineOf(with_, view, [], []).find((entry) => entry.id === 'job:j1')?.tone).toBe('waiting')
  })
})

test('a check skipped because it is Off says so in the history', () => {
  const off = { ...world, marks: { ...world.marks, featureChecks: { 'feature:AB-1': { on: false, at: at(1), why: 'backend refactor' } } } }
  const view = readItems(off).detail('feature:AB-1')
  if (!view) throw new Error('no item')
  expect(timelineOf(off, view, [], []).find((row) => row.id === 'skipped:feature:AB-1')).toMatchObject({ at: at(5), text: 'Verify skipped: the test on demo is Off', detail: 'backend refactor', tone: 'done', by: 'app' })
  expect(read([]).some((row) => row.id.startsWith('skipped:'))).toBe(false)
})
