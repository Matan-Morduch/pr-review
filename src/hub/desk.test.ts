import { describe, expect, it } from 'vitest'
import {
  bugCandidates,
  buildDesk,
  type DeskCandidate,
  deskKeyOf,
  type DeskMarks,
  improvementCandidates,
  nextYourTurn,
  orchestratorCandidate,
  prCandidates,
  sigOf,
  stepDesk,
  workCandidates,
} from './desk'
import type { HubProject } from './hub'
import type { Improvement } from './improvements'

const NOW = new Date('2026-12-07T12:00:00Z')
const candidate = (key: string, state: DeskCandidate['state'], extra: Partial<DeskCandidate> = {}): DeskCandidate => ({
  key,
  kind: 'pr',
  project: 'ANCR-1',
  code: key,
  title: key,
  href: `?${key}`,
  state,
  note: '',
  at: '2026-12-07T10:00:00Z',
  ...extra,
})
const empty: DeskMarks = { since: '2026-12-01T00:00:00Z', marks: {} }
const keys = (candidates: DeskCandidate[], marks: DeskMarks = empty) => buildDesk(candidates, marks, NOW).map((item) => `${item.group}:${item.key}${item.fresh ? '*' : ''}`)

describe('the desk list', () => {
  it('shows what needs you first, then what Claude works on, and drops handled and untouched idle items', () => {
    expect(keys([candidate('a', 'working'), candidate('b', 'you'), candidate('c', 'handled'), candidate('d', 'idle')])).toEqual(['you:b*', 'working:a'])
  })

  it('keeps an item you opened as parked until you mark it done', () => {
    const marks: DeskMarks = {
      ...empty,
      marks: { d: { touched: '2026-12-07T09:00:00Z' } },
    }
    expect(keys([candidate('d', 'idle')], marks)).toEqual(['parked:d'])
  })

  it('an ignored item leaves Needs you until something about it changes', () => {
    const item = candidate('b', 'you')
    expect(keys([item], { ...empty, marks: { b: { ignored: sigOf(item) } } })).toEqual(['ignored:b'])
    expect(keys([{ ...item, note: 'new' }], { ...empty, marks: { b: { ignored: sigOf(item) } } })).toEqual(['you:b*'])
  })

  it('drops a row whose pull request is on the desk, keeps it when the pull request is not', () => {
    const covered = candidate('imp:a', 'you', { coveredBy: 'pr:x#1' })
    expect(keys([candidate('pr:x#1', 'you'), covered])).toEqual(['you:pr:x#1*'])
    expect(keys([candidate('pr:x#1', 'handled'), covered])).toEqual(['you:imp:a*'])
  })

  it('an item marked done stays away until something about it changes', () => {
    const item = candidate('b', 'you')
    expect(keys([item], { ...empty, marks: { b: { done: sigOf(item) } } })).toEqual([])
    expect(
      keys([{ ...item, note: 'answer ready' }], {
        ...empty,
        marks: { b: { done: sigOf(item) } },
      }),
    ).toEqual(['you:b*'])
  })

  it('a seen item loses its blue dot until it changes again', () => {
    const item = candidate('b', 'you')
    expect(keys([item], { ...empty, marks: { b: { seen: sigOf(item) } } })).toEqual(['you:b'])
  })

  it('news needs you only while unseen and newer than the desk', () => {
    const fresh = candidate('o', 'news')
    expect(keys([fresh])).toEqual(['you:o*'])
    expect(keys([fresh], { ...empty, marks: { o: { seen: sigOf(fresh) } } })).toEqual([])
    expect(keys([{ ...fresh, at: '2026-11-01T00:00:00Z' }])).toEqual([])
  })

  it('a snoozed item is parked until the snooze ends', () => {
    const item = candidate('b', 'you')
    expect(buildDesk([item], { ...empty, marks: { b: { snoozed: '2026-12-07T15:00:00Z' } } }, NOW).map((entry) => entry.group)).toEqual(['parked'])
    expect(
      keys([item], {
        ...empty,
        marks: { b: { snoozed: '2026-12-07T11:00:00Z' } },
      }),
    ).toEqual(['you:b*'])
  })

  it('marks snoozed items', () => {
    const items = buildDesk([candidate('a', 'you'), candidate('b', 'you')], { ...empty, marks: { b: { snoozed: '2026-12-07T15:00:00Z' } } }, NOW)
    expect(items.map((entry) => [entry.key, entry.snoozed, entry.snoozedUntil])).toEqual([
      ['a', false, undefined],
      ['b', true, '2026-12-07T15:00:00Z'],
    ])
  })

  it('puts unseen items first among those that need you', () => {
    const seen = candidate('a', 'you')
    expect(
      keys([seen, candidate('b', 'you')], {
        ...empty,
        marks: { a: { seen: sigOf(seen) } },
      }),
    ).toEqual(['you:b*', 'you:a'])
  })
})

const pr = (number: number, status: string, state = 'open') => ({
  repo: 'anchor-g/mono',
  number,
  title: `PR ${number}`,
  status,
  state,
})
const project = (parent: string, prs: unknown[]) =>
  ({
    ticket: 'ANCR-1',
    title: 'x',
    tickets: [{ id: 'ANCR-1', stateType: parent }],
    prs,
  }) as unknown as HubProject

describe('desk sources', () => {
  it('PRs: yours to review need you, approved ones are handled, finished projects are left out', () => {
    const rows = prCandidates([project('started', [pr(1, 'ready'), pr(2, 'claude'), pr(3, 'approved'), pr(4, 'waiting')])])
    expect(rows.map((row) => [row.key, row.state])).toEqual([
      ['pr:anchor-g/mono#1', 'you'],
      ['pr:anchor-g/mono#2', 'working'],
      ['pr:anchor-g/mono#3', 'handled'],
      ['pr:anchor-g/mono#4', 'idle'],
    ])
    expect(prCandidates([project('completed', [pr(1, 'ready')])])).toEqual([])
  })

  const devtest = (id: string, bugs: string[], extra: Record<string, unknown> = {}) => ({
    id,
    ticket: 'ANCR-1',
    kind: 'devtest',
    subject: 'ANCR-1',
    input: {},
    state: 'done' as const,
    createdAt: '2026-12-07T08:00:00Z',
    finishedAt: '2026-12-07T09:00:00Z',
    result: {
      cases: [],
      bugs: bugs.map((title) => ({ title, summary: `${title} short` })),
    },
    ...extra,
  })

  it('bugs: only the latest dev test of a subject counts, and decided bugs are handled', () => {
    const old = devtest('11111111-1111-1111-1111-111111111111', ['Old bug'])
    const latest = devtest('22222222-2222-2222-2222-222222222222', ['Open bug', 'Dismissed bug', 'Ticketed bug'], { dismissed: ['Dismissed bug'] })
    const ticket = {
      id: 't',
      ticket: 'ANCR-1',
      kind: 'ticket',
      subject: 'Ticketed bug',
      input: {},
      state: 'done' as const,
      createdAt: '',
      finishedAt: '',
      result: { id: 'ANCR-9', url: '' },
    }
    const rows = bugCandidates([old, latest, ticket], new Set())
    expect(rows.map((row) => [row.title, row.state, row.href])).toEqual([
      ['Open bug short', 'you', '?project=ANCR-1&bug=22222222-2222-2222-2222-222222222222.0'],
      ['Dismissed bug short', 'handled', '?project=ANCR-1&bug=22222222-2222-2222-2222-222222222222.1'],
      ['Ticketed bug short', 'handled', '?project=ANCR-1&bug=22222222-2222-2222-2222-222222222222.2'],
    ])
  })

  it('bugs: a question to Claude shows as working, then as an answer to read', () => {
    const report = devtest('22222222-2222-2222-2222-222222222222', ['Open bug'])
    const chat = (state: 'running' | 'done') => ({
      id: 'c',
      ticket: 'ANCR-1',
      kind: 'chat',
      subject: 'bug-talk',
      input: { bug: 'Open bug' },
      state,
      createdAt: '2026-12-07T10:00:00Z',
      finishedAt: state === 'done' ? '2026-12-07T10:01:00Z' : null,
      result: null,
    })
    expect(bugCandidates([report, chat('running')], new Set()).map((row) => [row.state, row.note])).toEqual([['working', 'Claude is answering']])
    expect(bugCandidates([report, chat('done')], new Set()).map((row) => [row.state, row.note])).toEqual([['you', 'answer ready']])
  })

  it('bugs: a running dev test shows as working, and finished projects are left out', () => {
    expect(bugCandidates([devtest('d', [], { state: 'running' })], new Set()).map((row) => [row.kind, row.state])).toEqual([['devtest', 'working']])
    expect(bugCandidates([devtest('d', ['Open bug'])], new Set(['ANCR-1']))).toEqual([])
  })

  const improvement = (extra: Partial<Improvement>): Improvement => ({
    id: 'i1',
    title: 'Bulk edit',
    detail: '',
    link: '',
    status: 'todo',
    ignored: false,
    news: null,
    update: '',
    firstSeenAt: '',
    updatedAt: '2026-12-07T09:00:00Z',
    research: null,
    researchedAt: null,
    prUrl: null,
    ...extra,
  })

  it('improvements: new, researched or failed ones need you; ignored or built ones are handled', () => {
    const states = [
      improvement({ news: 'new' }),
      improvement({ research: 'done', researchedAt: '2026-12-07T09:00:00Z' }),
      improvement({ ignored: true }),
      improvement({ status: 'built' }),
      improvement({}),
      improvement({ prUrl: 'https://github.com/anchor-g/mono/pull/1' }),
    ].map((item) => improvementCandidates('ANCR-1', [item], [])[0].state)
    expect(states).toEqual(['you', 'you', 'handled', 'handled', 'idle', 'you'])
    expect(improvementCandidates('ANCR-1', [improvement({ prUrl: 'https://github.com/anchor-g/mono/pull/14140' })], [])[0].coveredBy).toBe('pr:anchor-g/mono#14140')
    expect(
      improvementCandidates(
        'ANCR-1',
        [improvement({})],
        [
          {
            id: 'r',
            ticket: 'ANCR-1',
            kind: 'research',
            subject: 'i1',
            input: {},
            state: 'running',
            createdAt: '',
            finishedAt: null,
            result: null,
          },
        ],
      )[0].state,
    ).toBe('working')
  })

  it('orchestrator: answering is working, an answer needs you', () => {
    const messages = [
      {
        role: 'me' as const,
        text: 'should 9032 wait?',
        at: '2026-12-07T10:00:00Z',
      },
    ]
    expect(orchestratorCandidate({ ticket: 'ANCR-1', running: true, messages })?.state).toBe('working')
    expect(
      orchestratorCandidate({
        ticket: 'ANCR-1',
        running: false,
        messages: [...messages, { role: 'claude', text: 'yes', at: '2026-12-07T10:02:00Z' }],
      }),
    ).toMatchObject({ state: 'you', note: 'answer ready', title: '“should 9032 wait?”' })
    expect(orchestratorCandidate({ ticket: 'ANCR-1', running: false, messages: [] })).toBeNull()
  })

  it('investigations follow their state; other work needs you once Claude finished a step', () => {
    const work = (extra: Record<string, unknown>) => ({
      id: 'w-abcdef',
      kind: 'alert',
      title: 'Alert',
      archived: false,
      running: false,
      updatedAt: '',
      alert: null,
      fix: null,
      ...extra,
    })
    const stateOf = (item: { alert: unknown }) => (item.alert ? { label: 'Assessed', tone: 'you' } : { label: 'Not investigated', tone: 'idle' })
    expect(workCandidates([work({ alert: { next: 'fix' } }), work({}), work({ archived: true }), work({ kind: 'task', running: true })], stateOf).map((row) => row.state)).toEqual([
      'you',
      'idle',
      'handled',
      'working',
    ])
    expect(
      workCandidates(
        [
          work({ kind: 'task', step: { name: 'task-run', status: 'done' } }),
          work({ kind: 'idea', step: { name: 'ask', status: 'done' } }),
          work({ kind: 'ticket', step: { name: 'split', status: 'error' } }),
          work({ kind: 'task', step: null }),
        ],
        stateOf,
      ).map((row) => [row.state, row.note]),
    ).toEqual([
      ['you', 'Claude finished the task, check it'],
      ['you', 'Claude answered'],
      ['you', 'the last step stopped'],
      ['idle', ''],
    ])
  })
})

describe('moving through the desk', () => {
  it('knows which desk item the page shows', () => {
    expect(deskKeyOf('?pr=anchor-g%2Fmono%2314104&view=review')).toBe('pr:anchor-g/mono#14104')
    expect(deskKeyOf('?project=ANCR-1&bug=abc.2')).toBe('bug:abc.2')
    expect(deskKeyOf('?project=ancr-1&improvement=i1')).toBe('imp:ANCR-1:i1')
    expect(deskKeyOf('?project=ANCR-1&orchestrator=1')).toBe('orch:ANCR-1')
    expect(deskKeyOf('?work=w-abcdef')).toBe('work:w-abcdef')
    expect(deskKeyOf('?project=ANCR-1')).toBeNull()
  })

  const items = buildDesk([candidate('a', 'you'), candidate('b', 'working'), candidate('c', 'you')], empty, NOW)

  it('next goes to the following item that needs you and wraps around', () => {
    expect(nextYourTurn(items, null)?.key).toBe('a')
    expect(nextYourTurn(items, 'a')?.key).toBe('c')
    expect(nextYourTurn(items, 'c')?.key).toBe('a')
    expect(nextYourTurn(items, 'b')?.key).toBe('a')
  })

  it('steps up and down the whole list', () => {
    expect(stepDesk(items, null, 1)?.key).toBe('a')
    expect(stepDesk(items, 'a', 1)?.key).toBe('c')
    expect(stepDesk(items, 'c', 1)?.key).toBe('b')
    expect(stepDesk(items, 'b', 1)).toBeNull()
    expect(stepDesk(items, 'c', -1)?.key).toBe('a')
  })
})

describe('the desk follows your project priority', () => {
  it('lists projects in your order, then what needs you before what Claude works on inside each, and items of no project last', () => {
    const rows = [candidate('a', 'working', { project: 'ANCR-1' }), candidate('b', 'you', { project: 'ANCR-2' }), candidate('c', 'you', { project: '' }), candidate('d', 'you', { project: 'ANCR-1' }), candidate('e', 'you', { project: 'ANCR-9' })]
    expect(buildDesk(rows, empty, NOW, ['ANCR-2', 'ANCR-1']).map((item) => item.key)).toEqual(['b', 'd', 'a', 'e', 'c'])
  })
})

