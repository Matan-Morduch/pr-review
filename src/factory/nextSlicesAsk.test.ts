import { describe, expect, it } from 'vitest'
import { emptyWork, type WorkItem } from '../work/work'
import { buildProjectOf, slicesAsk } from './nextSlicesAsk'

const slice = (id: string, dependsOn: string[] = []) => ({ id, title: id, lane: 'go', dependsOn, tasks: 1, summary: '' }) as WorkItem['slices'][number]
const mark = (pr: number | null) => ({ state: 'done' as const, pr, note: '' })
const build = (over: Partial<WorkItem> = {}) => ({
  ...emptyWork('w-aaaaaaaa', 'ticket', 'homebox', '2026-12-16T10:00:00Z'),
  ticket: 'ANCR-2713',
  title: 'Team members <> contacts sync',
  guided: true,
  running: false,
  slices: [slice('S1'), slice('S2', ['S1']), slice('S6', ['S1']), slice('S8', ['S1']), slice('S9', ['S2'])],
  launch: { mode: 'herdr' as const, parallel: 2, started: ['S1'], at: '' },
  buildMarks: { S1: mark(412) },
  ...over,
})

describe('the question before the next slices start', () => {
  it('names the slice that opened its draft and the slices it frees', () => {
    expect(slicesAsk(build(), 'ANCR-2713')).toEqual({
      key: 'slices:w-aaaaaaaa:S2,S6,S8',
      action: 'next-slices',
      project: 'ANCR-2713',
      subject: 'w-aaaaaaaa',
      title: 'Part 1 opened its draft PR. Start Part 2, Part 6 and Part 8?',
      why: 'Team members <> contacts sync',
      doing: { type: 'slices', work: 'w-aaaaaaaa', slices: ['S2', 'S6', 'S8'] },
      countsAsRun: false,
    })
  })

  it('asks nothing while the lead runs, before a parent has a PR, or once the slices started', () => {
    expect(slicesAsk(build({ running: true } as Partial<WorkItem>), 'ANCR-2713')).toBeNull()
    expect(slicesAsk(build({ buildMarks: {} }), 'ANCR-2713')).toBeNull()
    expect(slicesAsk(build({ launch: { mode: 'herdr', parallel: 2, started: ['S1', 'S2', 'S6', 'S8'], at: '' } }), 'ANCR-2713')).toBeNull()
  })

  it('asks again with new slices, so a later question is a new one', () => {
    const later = slicesAsk(build({ launch: { mode: 'herdr', parallel: 2, started: ['S1', 'S2', 'S6', 'S8'], at: '' }, buildMarks: { S1: mark(412), S2: mark(415) } }), 'ANCR-2713')
    expect(later).toMatchObject({ key: 'slices:w-aaaaaaaa:S9', title: 'Part 2 opened its draft PR. Start Part 9?' })
  })

  it('a build of an untracked ticket, or of none, is asked about with the bugs without a feature', () => {
    expect(buildProjectOf('ANCR-2713', new Set(['ANCR-2713']))).toBe('ANCR-2713')
    expect(buildProjectOf('ANCR-1', new Set(['ANCR-2713']))).toBe('standalone')
    expect(buildProjectOf(null, new Set())).toBe('standalone')
  })
})
