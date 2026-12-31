import { describe, expect, it } from 'vitest'
import type { MachineLoad } from '../hub/machinePick'
import type { WaitingSession } from '../work/waiting'
import { emptyWork, type WorkItem } from '../work/work'
import { featureParts } from './itemFeature'
import { EMPTY_WORLD, type WorkFacts, type World } from './itemWorld'
import { neverOpened, startableSlices, workCandidate } from './itemWork'

const GB = 1024 ** 3
const NOW = Date.parse('2026-12-31T12:00:00Z')
const load = (id: string, cpuUsed: number): MachineLoad => ({ id, reachable: true, problems: [], cpus: 8, load1: 1, cpuUsed, freeMemBytes: 30 * GB, totalMemBytes: 64 * GB, freeDiskBytes: 200 * GB, sessions: 1, herdr: true, checkedAt: '' })
const waits = (name: string, over: Partial<WaitingSession> = {}): WaitingSession => ({
  request: { machine: 'box', name, branch: `${name}-api`, base: 'master', prompt: 'x' },
  since: '2026-12-31T11:40:00Z',
  why: { kind: 'full', machine: 'box', first: 'CRM team members', until: '2026-12-31T13:40:00Z' },
  ...over,
})
const slice = (id: string) => ({ id, title: `Build ${id}`, lane: '', dependsOn: [], tasks: 1, summary: '' })
const build = (over: Partial<WorkItem> = {}): WorkFacts => ({ ...emptyWork('w-aaaaaaaa', 'ticket', 'box', '2026-12-31T10:00:00Z'), ticket: 'ANCR-1', guided: true, slices: [slice('S1')], launch: { mode: 'herdr', parallel: 'fit', started: ['S1'], at: '2026-12-31T10:00:00Z' }, waiting: [waits('ancr-1-s1')], running: false, teamRunning: false, machineName: 'homebox', sessionsOpening: [], ...over })
const world = (over: Partial<World> = {}): World => ({ ...EMPTY_WORLD, now: NOW, machines: { box: 'homebox', mac: 'anchor-mac' }, loads: [load('box', 0.95), load('mac', 0.1)], ...over })

describe('a part whose session waits for room', () => {
  it('says the reason and the latest start, and offers both ways to start it now', () => {
    const { rows, candidates } = featureParts(world(), null, build())
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      statusText: 'Waits for room',
      tone: 'waiting',
      filter: 'waiting',
      detail: 'homebox is full, and CRM team members goes first. Starts by itself when there is room, in 1 h 40 min at the latest.',
      action: { label: 'Start on anchor-mac', do: 'start-session', data: { work: 'w-aaaaaaaa', name: 'ancr-1-s1', machine: 'mac' } },
      more: [{ label: 'Start here now', do: 'start-session', data: { machine: 'box' } }],
    })
    expect(candidates.filter((candidate) => candidate.who === 'you')).toEqual([])
    expect(candidates).toMatchObject([{ who: 'app', sub: '1 waiting for room on a machine' }])
  })

  it('offers another machine only when that one really has room', () => {
    const [row] = featureParts(world({ loads: [load('box', 0.95), load('mac', 0.95)] }), null, build()).rows
    expect(row.action?.label).toBe('Start here now')
    expect(row.more).toBeUndefined()
  })

  it('offers no start here while memory holds it, because that holds a click too', () => {
    const [row] = featureParts(world(), null, build({ waiting: [waits('ancr-1-s1', { why: { kind: 'memory', machine: 'box' } })] })).rows
    expect([row.action?.label, row.more]).toEqual(['Start on anchor-mac', undefined])
  })

  it('says that a paused Autopilot is why, and the buttons stay', () => {
    const { rows, candidates } = featureParts(world({ halted: 'paused' }), null, build())
    expect(rows[0].detail).toBe('Autopilot is paused, so it does not start by itself.')
    expect(rows[0].more).toHaveLength(1)
    expect(candidates.some((candidate) => candidate.who === 'you')).toBe(false)
  })

  it('is starting once its machine was asked', () => {
    expect(featureParts(world(), null, build({ sessionsOpening: ['ancr-1-s1'] } as Partial<WorkItem>)).rows[0]).toMatchObject({ statusText: 'Starting', action: null })
  })

  it('is neither lost nor ready to start again', () => {
    expect(neverOpened(build(), 'S1', NOW)).toBe(false)
    expect(startableSlices(build(), NOW)).toEqual([])
    expect(startableSlices(build({ waiting: [] }), NOW)).toEqual(['S1'])
  })
})

it('a session that is no part of the plan has a line while it waits, and one from the chat that is a part keeps its name', () => {
  const { rows } = featureParts(world(), null, build({ waiting: [waits('ancr-1-fixall-9'), waits('ancr-1-s7')], sessions: [{ name: 'ancr-1-s1', machine: 'box', branch: 'b', at: '2026-12-31T11:00:00Z' }] }))
  expect(rows.map((row) => [row.label, row.title, row.statusText])).toEqual([['Part 1', 'Build S1', 'Building'], ['Part 7', 'Api', 'Waits for room'], ['', 'ancr-1-fixall-9', 'Waits for room']])
})

it('a task whose session waits does not ask you to go on', () => {
  const task = { plan: [{ id: 's1', title: 'Fix', asksFirst: false }], approvedAt: null, reached: {}, report: null } as unknown as WorkItem['task']
  expect(workCandidate(build({ kind: 'task', task, slices: [], launch: null }), 0, false, { box: 'homebox' }, NOW)).toMatchObject({ who: 'app', sub: expect.stringContaining('homebox is full') })
})
