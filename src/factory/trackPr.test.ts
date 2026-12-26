import { describe, expect, it } from 'vitest'
import { itemIds } from './ids'
import { closeRuleOf, fixReasonOf, kindOfPage, kindOfTicket, openText, relatedOf, stageOfPrState, ticketOfPr, trackedOf, trackedWork, workStageOf } from './trackPr'

const PR = 'https://github.com/anchor-g/mono/pull/15381'

describe('ticketOfPr', () => {
  it('reads the ticket from the title first', () => {
    expect(ticketOfPr({ title: 'fix(billing): [ANCR-9687] a client can retry', headRef: 'matan/ancr-1-x', body: 'ANCR-2' })).toBe('ANCR-9687')
  })
  it('prefers a ticket in brackets over another id in the title', () => {
    expect(ticketOfPr({ title: 'UTF-8 names [ANCR-12]', headRef: '', body: '' })).toBe('ANCR-12')
  })
  it('falls back to the branch', () => {
    expect(ticketOfPr({ title: 'fix: retry with another card', headRef: 'matan/ancr-9687-retry-with-different-card', body: '' })).toBe('ANCR-9687')
  })
  it('then to a Linear link or an id in the body', () => {
    expect(ticketOfPr({ title: 'fix', headRef: 'fix-it', body: '<a href="https://linear.app/anchor/issue/ANCR-9687/ad-hoc">link</a>' })).toBe('ANCR-9687')
    expect(ticketOfPr({ title: 'fix', headRef: 'fix-it', body: '<p>Closes ANCR-77</p>' })).toBe('ANCR-77')
  })
  it('finds nothing in a PR that names no ticket', () => {
    expect(ticketOfPr({ title: 'Small cleanup', headRef: 'cleanup', body: '' })).toBeNull()
  })
})

describe('kindOfTicket', () => {
  it('is an escalation when a label says so', () => {
    expect(kindOfTicket({ labels: ['CS Escalation', 'BE Ninja'] })).toBe('escalation')
  })
  it('is a bug for a bug label, a feature otherwise, a task without a ticket', () => {
    expect(kindOfTicket({ labels: ['Bug'] })).toBe('bug')
    expect(kindOfTicket({ labels: [] })).toBe('feature')
    expect(kindOfTicket(null)).toBe('task')
  })
})

describe('stageOfPrState', () => {
  it('puts a draft or a PR in review at Review', () => {
    expect(stageOfPrState({ state: 'draft', reviewDecision: null })).toBe('review')
    expect(stageOfPrState({ state: 'open', reviewDecision: 'REVIEW_REQUIRED' })).toBe('review')
  })
  it('puts an approved PR at Ship, but not an approved draft', () => {
    expect(stageOfPrState({ state: 'open', reviewDecision: 'APPROVED' })).toBe('ship')
    expect(stageOfPrState({ state: 'draft', reviewDecision: 'APPROVED' })).toBe('review')
  })
  it('puts a merged PR at Verify, waiting for demo, and a closed one nowhere', () => {
    expect(stageOfPrState({ state: 'merged', reviewDecision: null })).toBe('verify')
    expect(stageOfPrState({ state: 'closed', reviewDecision: null })).toBeNull()
  })
  it('maps the stage onto the steps of a bug and of a task', () => {
    expect(workStageOf('alert', 'review')).toBe('fix')
    expect(workStageOf('alert', 'verify')).toBe('test')
    expect(workStageOf('task', 'ship')).toBe('review')
  })
})

describe('closeRuleOf', () => {
  it('says an escalation never moves by itself and Close asks you', () => {
    expect(closeRuleOf('escalation', 'ANCR-9687')).toMatch(/never moves ANCR-9687 by itself.*Close asks you/)
  })
  it('says a bug moves the way your bugs do, and a task has no ticket to move', () => {
    expect(closeRuleOf('bug', 'ANCR-1')).toMatch(/after the check on demo/)
    expect(closeRuleOf('task', null)).toMatch(/no ticket/)
  })
})

describe('trackedOf', () => {
  const project = (ticket: string, numbers: number[]) => ({ ticket, title: `Title of ${ticket}`, prs: numbers.map((number) => ({ repo: 'anchor-g/mono', number })) })
  const work = (over: Record<string, unknown>) => ({ id: 'w-abc123', kind: 'alert' as const, title: 'Retry', ticket: null, archived: false, fix: null, links: [], task: null, ...over })
  it('finds the work item that already holds the PR', () => {
    expect(trackedOf({ repo: 'anchor-g/mono', number: 15381, ticket: 'ANCR-9687' }, [work({ fix: { pr: PR } })], [])).toEqual({ id: 'work:w-abc123', title: 'Retry' })
    expect(trackedOf({ repo: 'anchor-g/mono', number: 15381, ticket: null }, [work({ kind: 'task', task: { report: { prUrl: PR } } })], [])).toEqual({ id: 'work:w-abc123', title: 'Retry' })
  })
  it('finds the work item of the same ticket, as a fix made by the app', () => {
    expect(trackedOf({ repo: 'anchor-g/mono', number: 15381, ticket: 'ANCR-9687' }, [work({ fixTicket: { ticket: 'ANCR-9687' } })], [])?.id).toBe('work:w-abc123')
  })
  it('ignores an archived one', () => {
    expect(trackedOf({ repo: 'anchor-g/mono', number: 15381, ticket: null }, [work({ fix: { pr: PR }, archived: true })], [])).toBeNull()
  })
  it('finds the project whose PRs include it, or whose ticket it is', () => {
    expect(trackedOf({ repo: 'anchor-g/mono', number: 15381, ticket: null }, [], [project('ANCR-5737', [15381])])).toEqual({ id: 'feature:ANCR-5737', title: 'Title of ANCR-5737' })
    expect(trackedOf({ repo: 'anchor-g/mono', number: 15381, ticket: 'ANCR-9687' }, [], [project('ANCR-9687', [])])).toEqual({ id: 'feature:ANCR-9687', title: 'Title of ANCR-9687' })
  })
  it('finds the project whose bug Claude fixed with it, before GitHub was read again', () => {
    const jobs = [{ ticket: 'ANCR-5737', result: { prUrl: PR } }]
    expect(trackedOf({ repo: 'anchor-g/mono', number: 15381, ticket: 'ANCR-9112' }, [], [project('ANCR-5737', [])], jobs)).toEqual({ id: 'feature:ANCR-5737', title: 'Title of ANCR-5737' })
    expect(trackedOf({ repo: 'anchor-g/mono', number: 15382, ticket: 'ANCR-9112' }, [], [project('ANCR-5737', [])], jobs)).toBeNull()
    expect(trackedOf({ repo: 'anchor-g/mono', number: 15381, ticket: 'ANCR-9112' }, [], [], jobs)).toBeNull()
  })
  it('is null for a PR nothing tracks', () => {
    expect(trackedOf({ repo: 'anchor-g/mono', number: 15381, ticket: 'ANCR-9687' }, [work({ fix: { pr: PR.replace('15381', '1') } })], [project('ANCR-5737', [1])])).toBeNull()
  })
})

describe('the link to the page that holds a PR', () => {
  const work = (id: string, kind: 'alert' | 'ticket' | 'task' | 'idea', ticket: string | null) => ({ id, kind, ticket, fixTicket: null, links: [], project: null, archived: false, createdAt: '2026-12-20T10:00:00Z' })
  const ids = itemIds({ projects: ['ANCR-5737'], bugs: [], alerts: [], devtestBugs: [], improvements: [], work: [work('w-bug', 'alert', 'ANCR-9687'), work('w-own', 'alert', null), work('w-task', 'task', null), work('w-idea', 'idea', null), work('w-lead', 'ticket', 'ANCR-5737'), work('w-feature', 'task', 'ANCR-9301')] })
  it.each([
    ['work:w-bug', 'Open the bug'],
    ['work:w-own', 'Open the bug'],
    ['work:w-task', 'Open the task'],
    ['work:w-idea', 'Open the idea'],
    ['work:w-lead', 'Open the project'],
    ['work:w-feature', 'Open the project'],
  ])('%s: %s', (id, text) => expect(openText(kindOfPage(ids, id))).toBe(text))
})

describe('relatedOf', () => {
  const projects = [{ ticket: 'ANCR-5737', title: 'Return an ad-hoc invoice', tickets: [{ id: 'ANCR-5737' }, { id: 'ANCR-5790' }] }, { ticket: 'ANCR-8052', title: 'Bulk', tickets: [{ id: 'ANCR-8052' }] }]
  it('suggests a tracked project Linear relates to the ticket', () => {
    expect(relatedOf({ parent: null, related: [{ id: 'ANCR-5737', title: 'x' }, { id: 'ANCR-9596', title: 'y' }] }, projects)).toEqual([{ ticket: 'ANCR-5737', title: 'Return an ad-hoc invoice', why: 'related in Linear' }])
  })
  it('also through a sub-ticket of the project, and the parent first', () => {
    expect(relatedOf({ parent: { id: 'ANCR-8052', title: '' }, related: [{ id: 'ANCR-5790', title: '' }] }, projects)).toEqual([
      { ticket: 'ANCR-8052', title: 'Bulk', why: 'its parent' },
      { ticket: 'ANCR-5737', title: 'Return an ad-hoc invoice', why: 'related in Linear' },
    ])
  })
})

describe('trackedWork', () => {
  const base = { id: 'w-abc123', at: '2026-12-17T10:00:00.000Z', pr: { url: PR, headRef: 'matan/ancr-9687-retry', state: 'draft', reviewDecision: null }, title: 'Retry a declined ad-hoc invoice', machine: 'dev-vm', session: { sessionId: '7f1c1f1e-1111-4111-8111-111111111111', worktree: '/home/u/wt/15381', started: true }, project: null }
  it('makes an escalation a bug fix with the PR, the ticket and the same Claude, at the fix step', () => {
    const item = trackedWork({ ...base, kind: 'escalation', ticket: 'ANCR-9687', project: 'ANCR-5737', projectState: 'added' })
    expect(item).toMatchObject({ id: 'w-abc123', kind: 'alert', ticket: 'ANCR-9687', title: base.title, machine: 'dev-vm', sessionId: base.session.sessionId, worktree: base.session.worktree, branch: 'matan/ancr-9687-retry', started: true, stage: 'fix', project: 'ANCR-5737', alone: false })
    expect(item.fix).toEqual({ pr: PR, verdict: 'partial', summary: 'Opened by hand, outside the app', ticket: 'ANCR-9687' })
    expect(item.fixTicket).toEqual({ ticket: 'ANCR-9687', project: 'added', assigned: false })
    expect(item.links.map((link) => link.url)).toEqual([PR])
    expect(item.step).toBeNull()
  })
  it('keeps a bug on its own when no project is picked', () => {
    expect(trackedWork({ ...base, kind: 'bug', ticket: 'ANCR-1', projectState: 'already' })).toMatchObject({ project: null, alone: true, kind: 'alert' })
  })
  it('makes a task of a PR with no ticket, its report holding the PR', () => {
    const item = trackedWork({ ...base, kind: 'task', ticket: null, projectState: null, pr: { ...base.pr, state: 'merged' } })
    expect(item).toMatchObject({ kind: 'task', ticket: null, stage: 'review', fix: null })
    expect(item.task?.report).toMatchObject({ status: 'done', prUrl: PR })
    expect(item.task?.approvedAt).toBe(base.at)
  })
  it('makes a feature a task with its ticket, so its page is the project and the same Claude its lead', () => {
    expect(trackedWork({ ...base, kind: 'feature', ticket: 'ANCR-9301', projectState: 'added' })).toMatchObject({ kind: 'task', ticket: 'ANCR-9301', sessionId: base.session.sessionId })
  })
  it('starts without a session when the PR has none', () => {
    expect(trackedWork({ ...base, kind: 'bug', ticket: 'ANCR-1', projectState: 'added', session: null })).toMatchObject({ sessionId: null, worktree: null, started: false })
  })
})

describe('fixReasonOf', () => {
  it('watches the merge of a tracked fix whose PR names its ticket', () => {
    expect(fixReasonOf('ANCR-9687', { tickets: ['ANCR-9687'] }, ['ANCR-9687'])).toEqual({ what: 'Bug fix', bugTickets: ['ANCR-9687'] })
  })
  it('leaves other projects and PRs alone', () => {
    expect(fixReasonOf('ANCR-9687', { tickets: ['ANCR-1'] }, ['ANCR-9687'])).toBeNull()
    expect(fixReasonOf('ANCR-5737', { tickets: ['ANCR-5737'] }, ['ANCR-9687'])).toBeNull()
  })
})
