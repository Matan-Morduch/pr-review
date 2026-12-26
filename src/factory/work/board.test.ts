import { describe, expect, it } from 'vitest'
import type { HubPr, HubProject } from '../../hub/hub'
import { type InboxFacts, inboxOf, noFacts } from '../inbox'
import type { InboxRow } from '../inboxTypes'
import { STAGE_LABEL, STAGES, type WorkItemView } from '../itemTypes'
import { nextStepsOf } from '../nextSteps'
import { placesOf } from '../projectOf'
import { type Board, boardOf, groupText, readOpen, rowGroups, rowsInOrder, shownRows, speakerOf, withoutWaited } from './board'

const NOW = '2026-12-13T12:00:00.000Z'
const REPO = 'anchor-g/mono'

const row = (key: string, project: string | null, over: Partial<InboxRow> = {}): InboxRow => ({
  key, item: `item:${key}`, project, place: { project: project === null ? null : { id: project, name: `Name of ${project}` }, sub: null }, pr: null, rule: 'question', bucket: 'blocked', what: key, name: key, title: key, detail: '', since: null,
  blocks: 0, blocksText: null, effort: null, why: '', tone: 'you', shape: '●', primary: { label: 'Open', kind: 'open', href: '?x' }, secondary: [], mutable: true, signature: key, replies: null, deskKey: null, ...over,
})
const read = (number: number, project: string | null, over: Partial<InboxRow> = {}) => row(`review:${number}`, project, { rule: 'review', pr: { id: `pr:${REPO}#${number}`, repo: REPO, number }, ...over })
const news = (key: string, project: string | null, over: Partial<InboxRow> = {}) => row(key, project, { bucket: 'new', rule: 'report', tone: 'moving', ...over })

const item = (id: string, over: Partial<WorkItemView> = {}, who: WorkItemView['next']['who'] = 'nobody'): WorkItemView => ({
  id, aliases: [], kind: 'task', title: id, ticket: null, ticketState: null, ticketUrl: null, project: null, alsoUnder: [], workId: null, machine: null, source: null, stage: 'review',
  track: STAGES.map((stage) => ({ stage, label: STAGE_LABEL[stage], count: 0, state: 'todo' })), next: { who, tone: 'waiting', text: '', sub: '', action: null, more: [] }, bar: [], prCount: 0, group: 'active', waitingOn: [], auto: null, hold: null, updatedAt: NOW, error: null, ...over,
})
const places = placesOf([])

// Everything the page can show when every project and every "Show more" is open.
const reachable = ({ needs, other, fresh }: Pick<Board, 'needs' | 'other' | 'fresh'>) => [...needs, ...(other ? [other] : []), ...fresh].flatMap((group) => {
  const { shown, more } = shownRows(group, false)
  return [...shown, ...more].map(({ key }) => key)
})

describe('nothing that waits for you gets lost', () => {
  // The same mix every time: 240 rows of 30 projects and of no project, with every rule and both lists.
  const rules: InboxRow['rule'][] = ['question', 'review', 'replies', 'machine', 'alert', 'merge-stopped', 'new-bug', 'failed-step', 'improvement', 'next-step', 'timer', 'changed']
  const many = Array.from({ length: 240 }, (_, at) => {
    const project = at % 7 === 0 ? null : `ANCR-${(at * 13) % 30}`
    const rule = rules[(at * 5) % rules.length]
    return row(`row-${at}`, project, { rule, bucket: at % 2 === 0 ? 'blocked' : 'new', tone: at % 11 === 0 ? 'stopped' : 'you', pr: at % 3 === 0 ? { id: `pr:${REPO}#${at}`, repo: REPO, number: at } : null })
  })
  const inbox = { blocked: many.filter((entry) => entry.bucket === 'blocked'), fresh: many.filter((entry) => entry.bucket === 'new') }
  const all = many.map(({ key }) => key).sort()

  it('every row of the old Inbox is on the page exactly once', () => {
    expect(reachable(boardOf(inbox, [], places)).sort()).toEqual(all)
  })
  it('and the keys walk every one of them', () => {
    expect(rowsInOrder(inbox).map(({ key }) => key).sort()).toEqual(all)
  })
  it('every closed line says with a number that it has something', () => {
    const { needs, other, fresh } = rowGroups(inbox)
    for (const group of [...needs, ...(other ? [other] : []), ...fresh]) expect(groupText(group)).toMatch(/\d/)
  })
  it('every open item is in exactly one place, also one without a row', () => {
    const items = [item('feature:ANCR-1', { kind: 'feature', ticket: 'ANCR-1' }), item('bug:ANCR-90', { kind: 'bug', ticket: 'ANCR-90', project: 'ANCR-1' }), item('bug:ANCR-92', { kind: 'bug', ticket: 'ANCR-92', project: 'ANCR-1' }, 'app'), item('bug:ANCR-91', { kind: 'bug', ticket: 'ANCR-91', project: 'ANCR-200' }, 'app'), item('task:a', {}, 'others'), item('task:b'), item('item:row-1'), item('task:old', { group: 'finished' })]
    const board = boardOf(inbox, items, places)
    const beside = [...board.needs, ...board.fresh].flatMap((group) => group.items.map(({ id }) => id))
    const lists = [board.working, board.waiting, board.quiet].map((lines) => lines.flatMap((line) => line.items.map(({ id }) => id)))
    expect(beside).toEqual(['bug:ANCR-90'])
    expect(lists).toEqual([['bug:ANCR-92', 'bug:ANCR-91'], ['task:a'], ['task:b']])
  })
})

describe('the order of the projects', () => {
  it('the one that holds back the most is first, then the one with more to do', () => {
    const { needs, fresh } = rowGroups({ blocked: [row('a', 'A-1'), row('b', 'B-1'), row('c', 'C-1'), row('c2', 'C-1')], fresh: [news('n', 'N-1'), news('b2', 'B-1')], holds: { 'B-1': 3 } })
    expect(needs.map(({ key, blocked, rows }) => [key, blocked, rows.length])).toEqual([['B-1', 1, 2], ['C-1', 2, 2], ['A-1', 1, 1]])
    expect(fresh.map(({ key }) => key)).toEqual(['N-1'])
  })
  it('under Other what is blocked comes before news, and an escalation before what a monitor posted', () => {
    const other = rowGroups({ blocked: [row('machine', null)], fresh: [news('monitor', null, { rule: 'new-bug', detail: '#production' }), news('person', null, { rule: 'new-bug', detail: '#rnd-escalations' })] }).other
    expect(other?.rows.map(({ key }) => key)).toEqual(['machine', 'person', 'monitor'])
  })
})

describe('one project', () => {
  const project = { id: 'A-1', name: 'A feature' }
  const rows = [read(1, 'A-1'), row('q', 'A-1'), read(2, 'A-1'), read(3, 'A-1'), ...['n1', 'n2', 'n3', 'n4'].map((key) => news(key, 'A-1'))]
  it('shows the next pull request, every question and the first news; the rest is one click away', () => {
    const { shown, more } = shownRows({ rows, project }, false)
    expect(shown.map(({ key }) => key)).toEqual(['review:1', 'q', 'n1', 'n2', 'n3'])
    expect(more.map(({ key }) => key)).toEqual(['review:2', 'review:3', 'n4'])
    expect(shownRows({ rows, project }, true)).toEqual({ shown: rows, more: [] })
  })
  it('under Other the first five stand there without a click', () => {
    const { shown, more } = shownRows({ rows, project: null }, false)
    expect([shown.length, more.length]).toEqual([5, 3])
    expect(shownRows({ rows: rows.slice(0, 6), project: null }, false).more).toEqual([])
  })
  it('does not hide a single row behind a button', () => {
    expect(shownRows({ rows: rows.slice(0, 3), project }, false).more).toEqual([])
  })
  it('says in one line what is in it', () => {
    expect(groupText({ rows: rows.slice(0, 4), holds: 11 })).toBe('1 question · 3 pull requests to read · blocks 11 parts')
    expect(groupText({ rows: [row('m', 'A-1', { tone: 'stopped', rule: 'merge-stopped' }), row('r', 'A-1', { rule: 'replies' }), news('n', 'A-1')], holds: 1 })).toBe('1 stopped · 1 reply to read · 1 new · blocks 1 part')
    expect(groupText({ rows: [news('n', 'A-1')], holds: 0 })).toBe('1 new')
  })
  it('a line speaks with the item that has the next step', () => {
    const line = { key: 'A-1', project: null, items: [item('one'), item('two', {}, 'app')] }
    expect([speakerOf(line, 'app').id, speakerOf(line, null).id]).toEqual(['two', 'one'])
  })
  it('reads whatever was saved about open projects', () => {
    expect([null, '', '[1]', 'null', '{"A-1":true,"B-1":"x"}'].map(readOpen)).toEqual([{}, {}, {}, {}, { 'A-1': true }])
  })
})

describe('what a project holds back', () => {
  const pr = (number: number, status: HubPr['status'], parent: number | null = null): HubPr => ({ repo: REPO, number, title: `PR ${number}`, url: '', author: 'me', state: 'open', draft: false, baseRef: 'master', headRef: `b${number}`, headSha: 's', additions: 1, deletions: 1, mergedAt: null, tickets: [], parent, status, detail: '', behindParent: false, hasSession: false })
  const project: HubProject = { ticket: 'ANCR-1', title: 'A feature', url: '', tickets: [], prs: [pr(10, 'review'), pr(11, 'review', 10), pr(12, 'waiting', 11)], teamPrs: [], error: null }
  const facts: InboxFacts = { ...noFacts(NOW), projects: [project] }

  it('counts a part once, also when two rows wait on it', () => {
    const inbox = inboxOf(facts)
    expect(inbox.blocked.length + inbox.fresh.length).toBeGreaterThan(0)
    expect(inbox.holds['ANCR-1'] ?? 0).toBeLessThanOrEqual(2)
    expect(inbox.holds['ANCR-1']).toBe(2)
  })
  it('the rows themselves carry no list of ids', () => {
    expect(inboxOf(facts).blocked.some((entry) => 'holds' in entry)).toBe(false)
  })
})

describe('steps only the item asks for', () => {
  const close = item('feature:ANCR-7', { kind: 'feature', ticket: 'ANCR-7', title: 'Late fees', next: { who: 'you', tone: 'you', text: 'Next: you, close it', sub: 'All merged', action: { label: 'Close…', do: 'close' }, more: [] } } as Partial<WorkItemView>)
  const facts = (over: Partial<InboxFacts> = {}): InboxFacts => ({ ...noFacts(NOW), nextSteps: nextStepsOf([close]), ...over })

  it('an item you only have to close is new for you, and not blocked', () => {
    const inbox = inboxOf(facts())
    expect(inbox).toMatchObject({ count: 0, blocked: [] })
    expect(inbox.fresh).toHaveLength(1)
    expect(inbox.fresh[0]).toMatchObject({ key: 'next:feature:ANCR-7', rule: 'next-step', project: 'ANCR-7', what: 'Ready to close', detail: 'All merged' })
  })
  it('is not said for what is over, for others, or for a step that has its own row', () => {
    const others = { ...close, next: { ...close.next, who: 'others' as const } }
    const answer = { ...close, next: { ...close.next, action: null } }
    expect(nextStepsOf([{ ...close, group: 'finished' }, others, answer])).toEqual([])
  })
  it('stays away once cleared, until the step changes', () => {
    const [first] = inboxOf(facts()).fresh
    const marks = { marks: { [first.key]: { at: NOW, cleared: first.signature } }, muted: {}, deskCarried: true }
    expect(inboxOf(facts({ marks })).fresh).toEqual([])
    const counted = nextStepsOf([{ ...close, next: { ...close.next, sub: 'All merged · +2 more for you · 8 merged' } }])
    expect(inboxOf(facts({ marks, nextSteps: counted })).fresh).toEqual([])
    const changed = nextStepsOf([{ ...close, next: { ...close.next, sub: 'All 3 pull requests merged' } }])
    expect(inboxOf(facts({ marks, nextSteps: changed })).fresh).toHaveLength(1)
  })
})

describe('answers you wait for', () => {
  const item = (ticket: string | null, who: 'you' | 'app' | 'others') => ({ ticket, next: { who } }) as Pick<WorkItemView, 'ticket' | 'next'>
  it('take the place of the item that only waits; one that Claude works on or that needs you stays', () => {
    const items = [item('A-1', 'others'), item('A-1', 'app'), item('A-1', 'you'), item('A-2', 'others'), item(null, 'others')]
    expect(withoutWaited(items, new Set(['A-1'])).map(({ ticket, next }) => [ticket, next.who])).toEqual([['A-1', 'app'], ['A-1', 'you'], ['A-2', 'others'], [null, 'others']])
  })
})
