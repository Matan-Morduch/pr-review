import { describe, expect, it } from 'vitest'
import { STAGE_LABEL, STAGES, type WorkItemView } from '../itemTypes'
import { areaWord, groupItems, readFilters, stageLine, toggleFilter } from './workList'

const item = (id: string, over: Partial<WorkItemView> = {}, who: WorkItemView['next']['who'] = 'you', tone: WorkItemView['next']['tone'] = 'you'): WorkItemView => ({
  id,
  aliases: [],
  kind: 'feature',
  title: id,
  ticket: null,
  ticketState: null,
  ticketUrl: null,
  project: null,
  alsoUnder: [],
  workId: null,
  machine: null,
  source: null,
  stage: 'review',
  track: STAGES.map((stage) => ({ stage, label: STAGE_LABEL[stage], count: 0, state: stage === 'review' ? 'current' : 'todo' })),
  next: { who, tone, text: '', sub: '', action: null, more: [] },
  bar: [],
  prCount: 0,
  group: 'active',
  waitingOn: [],
  auto: null,
  hold: null,
  updatedAt: '2026-12-13T10:00:00Z',
  error: null,
  ...over,
})

describe('the Work list', () => {
  const items = [item('app', {}, 'app', 'moving'), item('you'), item('stopped', {}, 'you', 'stopped'), item('bug', { kind: 'bug' }, 'app', 'moving'), item('old', { group: 'archived' })]

  it('puts what needs you on top, stopped first', () => {
    expect(groupItems(items, 'items', []).active.map((entry) => entry.id)).toEqual(['stopped', 'you', 'app', 'bug'])
  })
  it('shows only features under Projects', () => {
    expect(groupItems(items, 'projects', []).active.map((entry) => entry.id)).toEqual(['stopped', 'you', 'app'])
  })
  it('combines who and kind', () => {
    expect(groupItems(items, 'items', ['app', 'bug']).active.map((entry) => entry.id)).toEqual(['bug'])
    expect(groupItems(items, 'items', ['you', 'app', 'feature']).active).toHaveLength(3)
  })
  it('keeps "This app" and "Archived" apart from the other filters', () => {
    expect(toggleFilter(['you', 'bug'], 'archived')).toEqual(['archived'])
    expect(toggleFilter(['archived'], 'bug')).toEqual(['bug'])
    expect(toggleFilter(['bug'], 'bug')).toEqual([])
    expect(readFilters('["bug","nope"]')).toEqual(['bug'])
    expect(readFilters('x')).toEqual([])
  })
  it('says the counts per stage, or the stage itself', () => {
    const track = item('x').track.map((step) => (step.stage === 'review' ? { ...step, count: 4 } : step.stage === 'ship' ? { ...step, count: 1 } : step))
    expect(stageLine(item('x', { track }))).toBe('Review 4 · Ship 1')
    expect(stageLine(item('x'))).toBe('Review')
  })
})

describe('the area tag', () => {
  it('is your tag, and is not said for most projects', () => {
    expect(areaWord({ kind: 'feature', ticket: 'AB-1', project: null }, [], { 'AB-1': 'production' })).toBe('Production issue')
    expect(areaWord({ kind: 'bug', ticket: 'AB-9', project: 'AB-1' }, [], { 'AB-1': 'escalation' })).toBe('R&D escalation')
    expect(areaWord({ kind: 'feature', ticket: 'AB-2', project: null }, [], { 'AB-1': 'production' })).toBeNull()
  })
})
