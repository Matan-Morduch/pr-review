import { describe, expect, it } from 'vitest'
import type { HubPr } from '../../hub/hub'
import { STAGE_LABEL, STAGES, type WorkItemView } from '../itemTypes'
import { alertLine, askedRow, areaWord, isBugRow, newestFirst, pullSaid, showOf, startedItem, viewOf, stageLine } from './workList'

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
  track: STAGES.map((stage) => ({ stage, label: STAGE_LABEL[stage], state: stage === 'review' ? 'current' : 'todo' })),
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

describe('the Show menu', () => {
  it('opens the list an old filter meant', () => {
    expect([null, '', 'you', 'app,feature', 'idea', 'task'].map(showOf)).toEqual(Array.from({ length: 6 }, () => 'open'))
    expect(['alert', 'bug', 'alert,archived', 'this-app', 'archived', 'finished'].map(showOf)).toEqual(['bug', 'bug', 'bug', 'this-app', 'archived', 'finished'])
  })
  it('the old Projects list is the page itself, which has the projects', () => {
    expect(['items', 'projects', 'odd', 'pulls', 'tickets'].map(viewOf)).toEqual(['items', 'items', 'items', 'pulls', 'tickets'])
  })
  it('a list has the newest first and nothing of another group', () => {
    const items = [item('old', { group: 'archived', updatedAt: '2026-12-01T10:00:00Z' }), item('open'), item('new', { group: 'archived' })]
    expect(newestFirst(items, 'archived').map(({ id }) => id)).toEqual(['new', 'old'])
  })
  it('bugs are bugs, alerts and what Slack brought', () => {
    expect([{ item: 'bug:A-1', rule: 'question' }, { item: 'work:w-1', rule: 'alert' }, { item: 'pr:o/r#1', rule: 'review' }].map((row) => isBugRow(row as Parameters<typeof isBugRow>[0]))).toEqual([true, true, false])
  })
  it('says the phase in one word, without numbers', () => {
    expect(stageLine(item('x'))).toBe('Review')
    expect(stageLine(item('x', { track: [] }))).toBe('Finished')
  })
})

describe('a ticket for you', () => {
  it('that already is an item is opened, not started again', () => {
    const items = [item('bug:A-1', { ticket: 'A-1' }), item('old', { ticket: 'A-2', group: 'archived' })]
    expect(startedItem(items, 'A-1')?.id).toBe('bug:A-1')
    expect(startedItem(items, 'A-2')).toBe(null)
    expect(startedItem(items, 'A-3')).toBe(null)
  })
})

describe('the area tag', () => {
  it('is your tag, and is not said for most projects', () => {
    expect(areaWord({ kind: 'feature', ticket: 'AB-1', project: null }, [], { 'AB-1': 'production' })).toBe('Production issue')
    expect(areaWord({ kind: 'bug', ticket: 'AB-9', project: 'AB-1' }, [], { 'AB-1': 'escalation' })).toBe('R&D escalation')
    expect(areaWord({ kind: 'feature', ticket: 'AB-2', project: null }, [], { 'AB-1': 'production' })).toBeNull()
  })
})

describe('pull requests in a list', () => {
  it('a request to review starts with the pull request, not with the person', () => {
    const row = askedRow({ title: 'Review requested by anchor-awp · #13061', name: 'chore(business): remove the flag', since: null, pr: { number: 13061 } })
    expect(row).toEqual({ title: '#13061 remove the flag', full: 'chore(business): remove the flag', detail: 'anchor-awp asked you' })
  })
})

describe('alerts', () => {
  const bug = (id: string, source: string | null, over: Partial<WorkItemView> = {}) => item(id, { kind: 'bug', source, ...over })
  const all = [bug('late', 'from Slack #production', { updatedAt: '2026-12-13T09:00:00Z' }), bug('ticket', null)]

  it('say where they were posted and when', () => {
    expect(alertLine(all[0], Date.parse('2026-12-13T12:00:00Z'))).toBe('#production · 3 hours ago')
    expect(alertLine(all[1], 0)).toBe('')
    expect(alertLine(bug('open', 'from Slack', { workId: 'w-1' }), 0)).toBe('')
  })
})

describe('the state of a pull request in the list', () => {
  const pr = (over: Partial<HubPr>) => ({ repo: 'o/r', number: 7, state: 'open', status: 'ready', behindParent: false, ...over }) as HubPr
  const none = new Map()
  it('says what the sidebar says', () => {
    expect(pullSaid(pr({ status: 'approved' }), new Map([['o/r#7', { tone: 'stopped' as const, words: 'Merge stopped' }]]))).toEqual({ tone: 'stopped', words: 'Merge stopped' })
    expect(pullSaid(pr({ status: 'waiting', behindParent: true }), none)).toEqual({ tone: 'stopped', words: 'Needs an update from the PR it is built on' })
    expect(pullSaid(pr({ status: 'approved' }), none).words).toBe('Approved by you')
  })
  it('names what is ready', () => expect(pullSaid(pr({}), none)).toEqual({ tone: 'you', words: 'Ready to review' }))
})
