import { describe, expect, it } from 'vitest'
import type { HubPr, HubProject } from '../hub/hub'
import { type MergeFacts, nextMergeStep } from '../hub/mergeDecision'
import type { Job } from '../hub/jobs'
import type { Wait } from '../hub/waits'
import { type InboxFacts, type InboxRow, inboxOf, inboxRows, noFacts, queueNeedOf, reviewMinutes, strangeTickets, type WorkFact } from './inbox'
import { headerText, projectChoices } from './inbox/projectFilter'
import { withText } from './inboxTypes'
import type { ReviewFact } from './reviewFact'

const NOW = '2026-12-13T12:00:00.000Z'
const before = (minutes: number) => new Date(Date.parse(NOW) - minutes * 60_000).toISOString()
const REPO = 'anchor-g/mono'
const id = (number: number) => `pr:${REPO}#${number}`

const pr = (number: number, status: HubPr['status'], extra: Partial<HubPr> = {}): HubPr => ({
  repo: REPO, number, title: `PR ${number} [ANCR-1]`, url: '', author: 'me', state: status === 'merged' ? 'merged' : 'open', draft: false, baseRef: 'master', headRef: `b${number}`, headSha: `sha${number}`,
  additions: 300, deletions: 112, mergedAt: null, tickets: [], parent: null, status, detail: `detail ${number}`, behindParent: false, hasSession: false, ...extra,
})
const project = (prs: HubPr[], extra: Partial<HubProject> = {}): HubProject => ({ ticket: 'ANCR-1', title: 'A feature', url: '', tickets: [{ id: 'ANCR-1', title: 'A feature', state: 'In Progress', stateType: 'started', url: '', prs: [] }], prs, teamPrs: [], error: null, ...extra })
const facts = (extra: Partial<InboxFacts>): InboxFacts => ({ ...noFacts(NOW), ...extra })
const rows = (extra: Partial<InboxFacts>) => inboxRows(facts(extra))
const only = (extra: Partial<InboxFacts>): InboxRow => {
  const found = rows(extra)
  expect(found.map((row) => row.title)).toHaveLength(1)
  return found[0]
}
const review = (extra: Partial<ReviewFact>): ReviewFact => ({ cycle: 1, sentAt: before(60), finishedAt: before(40), repliedAt: before(40), approved: false, unread: true, questions: [], done: 0, leftAsIs: 0, answered: 0, ...extra })
const queued = (number: number, extra: Partial<InboxFacts['queue'][number]> = {}) => ({ owner: 'anchor-g', repo: 'mono', number, title: `PR ${number}`, state: 'queued' as const, note: 'checks are running', needsYou: false, queuedAt: before(180), checkedAt: before(120), ...extra })
const work = (extra: Partial<WorkFact>): WorkFact => ({
  id: 'w-abc123', kind: 'ticket', title: 'Late fees', ticket: 'ANCR-1', notes: '', links: [], stage: 'understand', step: null, questions: [], answers: [], planDecisions: { questions: [], answers: [] }, ideaDecisions: { questions: [], answers: [] }, audits: [], slices: [], launch: null,
  alert: null, fix: null, task: null, archived: false, createdAt: before(500), updatedAt: before(30), replySentAt: null, machine: 'dev-vm', running: false, teamRunning: false, ...extra,
})
const job = (extra: Partial<Job>): Job => ({ id: 'j1', ticket: 'ANCR-1', kind: 'investigate', subject: 'ANCR-9', input: { bug: 'ANCR-9' }, state: 'done', by: 'app', createdAt: before(90), startedAt: before(90), finishedAt: before(80), result: null, answer: null, seen: false, ...extra })
const card = (key: string, question: string) => ({ id: key, question, why: '', options: [], recommended: null, evidence: '', board: null })
const slice = (key: string, dependsOn: string[]) => ({ id: key, title: key, lane: 'backend', dependsOn, tasks: 1, summary: '' })
const step = (name: NonNullable<WorkFact['step']>['name'], status: 'running' | 'done' | 'error', error: string | null = null) => ({ name, status, startedAt: before(60), finishedAt: before(30), error })
const child = (number: number, parent: number, status: HubPr['status'] = 'waiting') => pr(number, status, { parent })

describe('blocked on you', () => {
  it('a stopped merge, with what it blocks, in the words of the design', () => {
    const row = only({ projects: [project([pr(10, 'approved'), child(11, 10), child(12, 11), child(13, 12), child(14, 13)])], queue: [queued(10, { state: 'stopped', note: 'merging master needs a decision\nmore', needsYou: true })] })
    expect(row).toMatchObject({
      key: `merge:${id(10)}`, item: id(10), project: 'ANCR-1', rule: 'merge-stopped', bucket: 'blocked', title: 'Merge stopped · #10 · blocks 4 PRs', detail: 'Merging master needs a decision', since: before(120), blocks: 4, tone: 'stopped', shape: '■', mutable: false,
      why: 'Here because the merge stopped. Leaves when the merge goes on or you stop merging.',
    })
    expect(row.primary).toEqual({ label: 'Resolve', kind: 'open', href: `?pr=${encodeURIComponent(`${REPO}#10`)}&view=review` })
    expect(row.secondary.map((action) => action.label)).toEqual(['Try again', 'Stop merging'])
  })

  it.each(['merged', 'closed'] as const)('asks nothing about a %s PR, whatever was left open on it', (state) => {
    const over = pr(10, state, { state })
    const word = { repo: REPO, number: 10, at: before(10) }
    const left = {
      projects: [project([over])],
      reviews: { [id(10)]: review({ unread: true, questions: ['Which one?'] }) },
      queue: [queued(10, { state: 'stopped', note: 'conflict' })],
      changesRequested: [{ ...word, by: 'dana', text: 'no' }],
      failedRuns: [{ ...word, what: 'Your review', error: 'boom', byRestart: false }],
      updatesStopped: [{ ...word, reason: 'conflict', resolve: { label: 'Resolve', kind: 'open' as const } }],
    }
    expect(rows(left)).toEqual([])
    expect(rows({ ...left, projects: [project([pr(10, 'review')])] }).length).toBeGreaterThan(3)
  })

  it('reads the queue’s reasons from the words the queue really writes', () => {
    const base: MergeFacts = { state: 'open', draft: false, approved: 'yes', openParent: null, mergeable: 'MERGEABLE', mergeState: 'BLOCKED', checks: 'SUCCESS', review: null, busy: false, fixAttempts: 0, checkFixAttempts: 0, sinceCheckFixMs: null, logicChange: null }
    const need = (extra: Partial<MergeFacts>) => {
      const next = nextMergeStep({ ...base, ...extra })
      return next.do === 'wait' && next.needsYou ? queueNeedOf(next.note) : null
    }
    expect(need({ approved: 'changed', logicChange: 'It now rounds up.' })).toBe('changed')
    expect(need({ approved: 'no' })).toBe('approve')
    expect(need({ review: 'REVIEW_REQUIRED' })).toBe('teammate')
    expect(need({})).toBe('other')
  })

  it('changed since approval while queued; a teammate’s approval is not yours to give', () => {
    const changed = only({ projects: [project([pr(10, 'queued')])], queue: [queued(10, { needsYou: true, note: 'its logic changed since you approved: review and approve again. It rounds up' })] })
    expect(changed).toMatchObject({ rule: 'changed', bucket: 'blocked', title: 'Changed since approval · #10' })
    expect(rows({ projects: [project([pr(10, 'queued')])], queue: [queued(10, { needsYou: true, note: 'GitHub needs a review approval from someone' })] })).toEqual([])
    expect(rows({ projects: [project([pr(10, 'queued')])], queue: [queued(10)] })).toEqual([])
  })

  it('a question from Claude and replies to read', () => {
    const both = rows({ projects: [project([pr(10, 'asks'), child(11, 10)])], reviews: { [id(10)]: review({ questions: ['Keep the old name?'], done: 5, leftAsIs: 1 }) } })
    expect(both.map((row) => [row.title, row.detail, row.effort, row.primary.label])).toEqual([
      ['Question from Claude · #10 · blocks 1 PR', 'Keep the old name?', '~2 min answer', 'Answer'],
      ['Replies to read · #10 · blocks 1 PR', 'Claude did 5 of 6 requests, left 1 as is', '~6 min read', 'Read'],
    ])
  })

  it('a question you already talked through says so', () => {
    expect(only({ projects: [project([pr(10, 'asks')])], reviews: { [id(10)]: review({ unread: false, questions: ['Keep the repos seeding or drop the second vendor?'], discussed: 1 }) } })).toMatchObject({
      title: 'Question discussed, not answered · #10',
      detail: 'Keep the repos seeding or drop the second vendor?',
    })
    expect(only({ projects: [project([pr(10, 'asks')])], reviews: { [id(10)]: review({ unread: false, questions: ['A?', 'B?'], discussed: 1 }) } }).title).toBe('2 questions from Claude · #10')
  })

  it('once you read the replies the PR is yours to review again', () => {
    expect(only({ projects: [project([pr(10, 'claude')])], reviews: { [id(10)]: review({ unread: false, done: 5 }) } })).toMatchObject({ rule: 'review', bucket: 'new', title: 'In review · #10', detail: 'PR 10 · you read the replies, the next review is yours · nothing waits on it' })
  })

  it('replies that only did what you asked wait while a question is open', () => {
    expect(rows({ projects: [project([pr(10, 'asks')])], reviews: { [id(10)]: review({ questions: ['A?', 'B?'], done: 5 }) } }).map((row) => row.title)).toEqual(['2 questions from Claude · #10'])
  })

  it('nothing about a PR while Claude works on it', () => {
    const projects = [project([pr(10, 'asks')])]
    expect(rows({ projects, busyPrs: new Set([id(10)]), reviews: { [id(10)]: review({ questions: ['A?'] }) } })).toEqual([])
    expect(rows({ projects, reviews: { [id(10)]: review({ finishedAt: null, questions: ['A?'] }) } })).toEqual([])
  })

  it('a PR ready for your review only when a child PR or a build slice waits on it', () => {
    expect(only({ projects: [project([pr(10, 'ready'), child(11, 10)])] })).toMatchObject({ rule: 'review', bucket: 'blocked', title: 'Ready to review · #10 · blocks 1 PR' })
    expect(only({ projects: [project([pr(10, 'ready')])] })).toMatchObject({ bucket: 'new', title: 'Ready to review · #10', detail: 'PR 10 · nothing waits on it', effort: '~30 min review' })
    const build = work({ stage: 'build', slices: [slice('S1', []), slice('S2', ['S1']), slice('S3', ['S2'])], launch: { mode: 'herdr', parallel: 3, started: ['S1'], at: before(60) }, buildMarks: { S1: { state: 'pr', pr: 10, note: '' } } })
    expect(only({ projects: [project([pr(10, 'ready')])], work: [build] })).toMatchObject({ bucket: 'blocked', title: 'Ready to review · #10 · blocks 2 parts' })
  })

  it('the pre-review gate holds a PR back only once there is one', () => {
    const projects = [project([pr(10, 'ready')])]
    expect(rows({ projects, preReview: { [id(10)]: { checks: 'green', review: 'running' } } })).toEqual([])
    expect(only({ projects, preReview: { [id(10)]: { checks: 'green', review: 'passed', unreadLines: 32 } } })).toMatchObject({ detail: 'PR 10 · checks passed, Claude checked it first · nothing waits on it', effort: '~2 min review' })
  })

  it('the gate lets a PR through without a pre-review, and tells you about red checks', () => {
    const projects = [project([pr(10, 'ready')])]
    expect(only({ projects, preReview: { [id(10)]: { checks: 'running', review: 'skipped', note: 'No pre-review: it failed 2 times.' } } })).toMatchObject({ title: expect.stringContaining('Ready to review'), detail: expect.stringContaining('no pre-review: it failed 2 times.') })
    expect(only({ projects, preReview: { [id(10)]: { checks: 'failed', review: 'running' } } })).toMatchObject({ title: expect.stringContaining('Checks failed'), tone: 'stopped' })
  })

  it('a failed step, open decision cards, unsent answers, an audit and a plan to approve', () => {
    expect(only({ work: [work({ step: step('plan', 'error', 'ran out of time') })] })).toMatchObject({ rule: 'failed-step', title: 'Claude could not finish · Late fees', detail: 'Write the plan and check it: ran out of time', item: 'feature:ANCR-1' })
    const asks = work({ stage: 'clarify', questions: [card('q1', 'Who can waive a fee?'), card('q2', 'And when?')] })
    const cards = only({ work: [asks] })
    expect(cards).toMatchObject({ rule: 'decision', title: 'Questions from Claude · Late fees · blocks the build', detail: 'Who can waive a fee? and 1 more', why: 'Here because the spec waits for your answers. Leaves when you choose.' })
    expect(withText(cards.primary.request!, 'Admins')).toEqual({ method: 'PUT', path: '/api/work/item?id=w-abc123', body: { scope: 'clarify', answer: { id: 'q1', own: 'Admins' } } })
    const answer = (key: string) => ({ id: key, choice: null, own: 'x', at: NOW, sentAt: null })
    expect(only({ work: [{ ...asks, answers: [answer('q1'), answer('q2')] }] })).toMatchObject({ title: 'Answers not sent · Late fees · blocks the build' })
    expect(only({ work: [work({ stage: 'plan', audits: [{ name: 'Security', status: 'needs-you', note: 'a token is logged' }] })] })).toMatchObject({ title: 'A check before building needs you · Late fees · blocks the build' })
    expect(only({ work: [work({ kind: 'task', ticket: null, step: step('task-plan', 'done'), task: { plan: [{ id: 's1', title: 'a', detail: '', asksFirst: true }], found: {}, questions: [], approvedAt: null, reached: {}, report: null } })] })).toMatchObject({ title: 'Plan to approve · Late fees', item: 'work:w-abc123' })
    expect(only({ work: [work({ step: step('specify', 'done') })] })).toMatchObject({ title: 'Waits for your yes · Late fees · blocks the build', detail: 'Spec ready, check it' })
  })

  it('a task that asks before a step can be answered from the row', () => {
    const row = only({ work: [work({ kind: 'task', ticket: null, task: { plan: [], found: {}, questions: [], approvedAt: NOW, reached: {}, report: { status: 'waiting', summary: '', waitingFor: 'Push to the shared branch?', tested: '', logs: '', prUrl: null, ticket: null } } })] })
    expect(row).toMatchObject({ rule: 'question', title: 'Question from Claude · Late fees', detail: 'Push to the shared branch?' })
    expect(withText(row.primary.request!, 'yes').body).toEqual({ step: 'task-run', context: '', approve: 'yes' })
  })

  it('nothing while an item runs or is archived', () => {
    expect(rows({ work: [work({ running: true, step: step('plan', 'running') }), work({ id: 'w-old000', archived: true, step: step('plan', 'error') })] })).toEqual([])
  })

  it('an investigated alert, under its ticket when it has one', () => {
    const alert = { summary: 'The token expired.', confidence: 'sure' as const, timeline: [], cause: '', checked: '', next: 'fix' as const, reply: '', slug: '' }
    expect(only({ work: [work({ kind: 'alert', title: 'Sync stuck', ticket: 'ANCR-9078', stage: 'assess', alert })] })).toMatchObject({ rule: 'alert', item: 'bug:ANCR-9078', title: 'Claude looked into it · Sync stuck', detail: 'The token expired. · Claude is sure' })
  })

  it('an Ask me proposal, and the actions Claude proposes in a conversation', () => {
    const yes = { label: 'Yes', kind: 'request' as const, request: { method: 'POST' as const, path: '/api/x' } }
    expect(only({ proposals: [{ id: 'p1', item: 'bug:ANCR-9', project: 'ANCR-1', title: 'open a draft fix PR?', detail: 'Late fee rounding', policy: 'Open a draft fix PR', at: before(4), yes }] })).toMatchObject({ rule: 'proposal', bucket: 'blocked', title: 'Autopilot asks · open a draft fix PR?', primary: yes, why: 'Here because “Open a draft fix PR” is set to Ask me. Leaves when you say yes or not now.' })
    const message = { role: 'claude' as const, text: 'Two things', at: before(5), actions: [{ kind: 'state' as const, ticket: 'ANCR-2', state: 'QA', text: 'It is checked', status: 'proposed' as const }] }
    expect(only({ conversations: [{ ticket: 'ANCR-1', running: false, messages: [message] }] })).toMatchObject({ rule: 'proposal', title: 'Claude asks you · Move "ANCR-2" to QA', detail: 'It is checked' })
  })

  it("an open question of the lead, under its project, with each option sent from the row", () => {
    const question = { id: 'q:ancr-1:ancr-9', project: 'ANCR-1', ticket: 'ANCR-9', askedBy: 'lead' as const, text: 'Round half up (A) or down (B)?', options: [{ key: 'A', text: 'half up' }, { key: 'B', text: 'down' }], recommended: 'A', askedAt: before(8000), lastAskedAt: before(7000), times: 2, found: 'chat' as const, state: 'open' as const }
    const projects = [project([], { tickets: [{ id: 'ANCR-1', title: 'A feature', state: 'In Progress', stateType: 'started', url: '', prs: [] }, { id: 'ANCR-9', title: 'Late fee rounding', state: 'In Progress', stateType: 'started', url: '', prs: [], bug: true }] })]
    const bugs = [{ ticket: 'ANCR-9', project: 'ANCR-1', title: 'Late fee rounding', firstSeenAt: before(9000), isNew: false, auto: false, held: false, prs: [] }]
    const row = only({ projects, bugs, conversations: [{ ticket: 'ANCR-1', running: false, messages: [], questions: [question, { ...question, id: 'q:ancr-1:ancr-9:old', state: 'answered' as const }] }] })
    expect(row).toMatchObject({ key: 'question:q:ancr-1:ancr-9', item: 'bug:ANCR-9', project: 'ANCR-1', rule: 'question', bucket: 'blocked', title: 'Question from Claude · Late fee rounding', detail: 'Round half up (A) or down (B)?', since: before(8000) })
    expect(row.primary).toEqual({ label: 'Answer', kind: 'open', href: '?item=bug%3AANCR-9&show=question' })
    expect(row.secondary).toEqual([
      { label: 'A, recommended', kind: 'request', href: '?item=bug%3AANCR-9', request: { method: 'POST', path: '/api/orchestrator/question?ticket=ANCR-1', body: { id: question.id, choice: 'A' } } },
      { label: 'B', kind: 'request', href: '?item=bug%3AANCR-9', request: { method: 'POST', path: '/api/orchestrator/question?ticket=ANCR-1', body: { id: question.id, choice: 'B' } } },
    ])
  })

  it('a reopened feature and a stopped stack update, once something fills them', () => {
    const go = { label: 'Go', kind: 'open' as const, href: '?' }
    const found = rows({
      projects: [project([pr(10, 'waiting')])],
      reopened: [{ isBug: true, ticket: 'ANCR-1', title: 'A feature', by: 'ANCR-9140', detail: 'New bug on returned invoices', at: before(2) }],
      updatesStopped: [{ repo: REPO, number: 10, reason: 'conflict in fee.go', at: before(3), resolve: go }],
    })
    expect(found.map((row) => [row.title, row.bucket])).toEqual([['Update stopped · #10', 'blocked'], ['Reopened · A feature', 'blocked']])
  })

  it('something found on a closed feature is one row with Reopen and Ignore, and its bug has no row of its own', () => {
    const asked = { ticket: 'ANCR-1', title: 'A feature', by: ['ANCR-9', 'job-1'], check: 'job-1', detail: '3 errors in the log · and 1 more', at: before(2) }
    const bugs = [{ ticket: 'ANCR-9', project: 'ANCR-1', title: 'Late fee rounding', firstSeenAt: before(2), isNew: true, auto: false, held: false, prs: [] }]
    const over = { projects: [project([])], bugs, doneItems: ['feature:ANCR-1'] }
    const body = (answer: string) => ({ method: 'POST', path: '/api/reopened/answer', body: { ticket: 'ANCR-1', by: asked.by, answer } })
    const found = rows({ ...over, reopenAsks: [asked] })
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ title: 'The check in production found something · A feature', bucket: 'blocked', detail: '3 errors in the log · and 1 more', primary: { label: 'Reopen', request: body('reopen') }, secondary: [{ label: 'Ignore', request: body('ignore') }, { label: 'Open', href: '?agent=job-1' }] })
    expect(rows({ ...over, reopenAsks: [{ ...asked, by: ['ANCR-9'], check: null }] })).toMatchObject([{ what: 'New bug on a closed feature', secondary: [{}, { href: '?item=bug%3AANCR-9' }] }])
    expect(rows({ ...over, ignoredBugs: ['ANCR-9'] })).toEqual([])
    expect(rows(over)).toMatchObject([{ rule: 'new-bug' }])
  })

  it('a run on a PR that a restart cut off can be resumed, and is quiet while Claude works again', () => {
    const failedRuns = [{ repo: REPO, number: 10, what: 'Your review', error: '', byRestart: true, at: before(3) }]
    const projects = [project([pr(10, 'waiting')])]
    expect(rows({ projects, failedRuns })).toMatchObject([{ title: 'Claude was stopped by a restart · #10', rule: 'failed-step', bucket: 'new', primary: { label: 'Continue' } }])
    expect(rows({ projects, failedRuns, busyPrs: new Set([`pr:${REPO}#10`]) })).toEqual([])
  })

  it('a failed check on demo offers the next try, until the third', () => {
    const check = job({ id: 'v1', kind: 'verify', input: { bugs: 'ANCR-9', pr: '14790' }, result: { fixed: false, detail: 'KWD still rounds up' } })
    const fix = (key: string) => job({ id: key, kind: 'fix', seen: true, result: { prUrl: 'https://github.com/anchor-g/mono/pull/14790' } })
    const row = only({ jobs: [fix('f1'), check] })
    expect(row).toMatchObject({ rule: 'failed-check', title: 'Check on demo failed · ANCR-9', item: 'feature:ANCR-9' })
    expect(row.primary).toMatchObject({ label: 'Fix again (try 2 of 3)', kind: 'request', request: { path: '/api/jobs?ticket=ANCR-1', body: { kind: 'fix' } } })
    const failed = (pr: string) => job({ id: `v${pr}`, kind: 'verify', seen: true, input: { bugs: 'ANCR-9', pr }, result: { fixed: false, detail: '' } })
    expect(only({ jobs: [failed('1'), failed('2'), check] })).toMatchObject({ detail: 'KWD still rounds up · 3 tries failed', primary: { label: 'Open' } })
    const ways = ['Fix again, try 2 of 3', 'Revert #14790'].map((label) => ({ label, kind: 'request' as const, request: { method: 'POST' as const, path: '/api/proposals/act' } }))
    const asked = { id: 'p1', item: 'bug:ANCR-9', project: 'ANCR-1', title: '', detail: '', policy: '', at: before(1), yes: ways[0], afterCheck: { subject: 'ANCR-9', ways } }
    expect(only({ jobs: [fix('f1'), check], proposals: [asked] })).toMatchObject({ rule: 'failed-check', primary: ways[0], secondary: [ways[1], { label: 'Open' }, { label: 'Seen' }] })
  })

  it('a run that failed is yours until a later run of the same bug', () => {
    const failed = job({ state: 'failed', answer: 'no login' })
    expect(only({ jobs: [failed] })).toMatchObject({ rule: 'failed-step', title: 'Claude could not finish · ANCR-9', detail: 'Look into a bug: no login' })
    expect(rows({ jobs: [failed, job({ id: 'j2', state: 'running' })] })).toEqual([])
    expect(only({ jobs: [job({ result: { area: 'unclear', sure: false, summary: 'two causes' } })] })).toMatchObject({ rule: 'decision', title: 'Claude is not sure · ANCR-9' })
  })

  it('changes requested by a teammate', () => {
    expect(only({ projects: [project([pr(10, 'approved'), child(11, 10)])], changesRequested: [{ repo: REPO, number: 10, by: 'dana', text: 'Keep the number', at: before(20) }] })).toMatchObject({ rule: 'changes-requested', title: 'Changes requested by dana · #10 · blocks 1 PR', detail: '"Keep the number"' })
  })

  it('a wait that got an answer or took too long, not one that still waits', () => {
    const wait: Wait = { ticket: 'ANCR-5', reason: 'the history window', thread: null, since: before(3000), until: before(-3000), state: 'waiting', checkedAt: null, reply: null, ping: null, pingSentAt: null }
    expect(rows({ waits: [wait] })).toEqual([])
    expect(only({ waits: [{ ...wait, state: 'answered', reply: { who: 'Noa', at: before(5), text: 'Use 12 months', label: 'other' } }] })).toMatchObject({ rule: 'wait-over', bucket: 'blocked', title: 'Noa replied · ANCR-5', detail: 'the history window · "Use 12 months"' })
    expect(only({ waits: [{ ...wait, state: 'timeout' }] }).title).toBe('No answer yet · ANCR-5')
  })

  it('nothing of an item you closed or archived: its wait, its questions and the count', () => {
    const wait: Wait = { ticket: 'ANCR-9078', reason: 'An answer on the ticket', thread: null, since: before(3000), until: before(10), state: 'timeout', checkedAt: null, reply: null, ping: null, pingSentAt: null }
    const asked = { ticket: 'ANCR-9078', running: false, messages: [], questions: [{ id: 'q1', project: 'ANCR-9078', ticket: 'ANCR-9078', askedBy: 'lead' as const, text: 'Which org?', options: [], recommended: null, state: 'open' as const, askedAt: before(60), lastAskedAt: before(60), times: 1, found: 'asked' as const }] }
    const open = inboxOf(facts({ waits: [wait], conversations: [asked] }))
    expect(open.blocked.map((row) => row.rule).sort()).toEqual(['question', 'wait-over'])
    const closed = inboxOf(facts({ waits: [wait], conversations: [asked], doneItems: ['bug:ANCR-9078', 'feature:ANCR-9078'] }))
    expect(closed.blocked).toEqual([])
    expect(closed.count).toBe(0)
    expect(inboxOf(facts({ waits: [wait], doneItems: ['feature:ANCR-5'] })).count).toBe(1)
  })

  it('an Autopilot ask of an item that closed when its ticket went Done is gone; its production report stays as news', () => {
    const asks = [{ id: 'p1', item: 'bug:ANCR-9687', project: 'ANCR-9687', title: 'Test the whole feature on demo', detail: 'all 1 PRs merged', policy: 'Test the whole feature on demo', at: before(60), yes: { label: 'Check on demo', kind: 'open' as const, href: '?x' } }]
    expect(inboxOf(facts({ proposals: asks })).count).toBe(1)
    const closed = inboxOf(facts({ proposals: asks, doneItems: ['bug:ANCR-9687', 'feature:ANCR-9687'] }))
    expect(closed.count).toBe(0)
    expect(closed.blocked).toEqual([])
  })

  it('a herdr session that stopped to ask, with the slices that wait on it', () => {
    const session = { id: 'herdr:dev-vm:ancr-1-s2', ticket: 'ANCR-1', kind: 'herdr', title: '', subject: 'Keep the audit table?', state: 'running' as const, createdAt: '', startedAt: before(6), finishedAt: null, steps: null, activity: '', summary: '', prUrl: null, hasSession: false, sessionId: null, failure: '', seen: true, needsYou: true, href: '?work=w-abc123', continuedIn: null, machine: 'dev-vm', machineName: 'dev-vm' }
    const owner = work({ slices: [slice('S1', []), slice('S2', ['S1']), slice('S3', ['S2'])], launch: { mode: 'herdr', parallel: 1, started: [], at: before(60) } })
    expect(only({ sessions: [session], work: [owner] })).toMatchObject({ rule: 'session', title: 'Claude waits for your answer · Part 2 of Late fees on dev-vm · blocks 1 part', detail: '"Keep the audit table?"' })
    expect(rows({ sessions: [{ ...session, needsYou: false }] })).toEqual([])
  })

  it('a machine down, a timer that missed 3 ticks and a source that cannot be read are rows of their own', () => {
    const timer = { name: 'jobs', label: 'Jobs', everyMs: 60_000, running: true, startedAt: before(90), lastAt: before(4) }
    const inbox = inboxOf(facts({ machines: [{ id: 'homebox', name: 'homebox', state: 'unreachable', detail: 'timed out', since: before(9), waiting: 2 }, { id: 'ok', name: 'ok', state: 'ok', detail: '', since: null, waiting: 5 }], timers: [timer], unreachable: [{ source: 'GitHub', detail: 'answered 503', since: before(1) }] }))
    expect(inbox.blocked.map((row) => row.title)).toEqual(['homebox does not answer · blocks 2 items', 'This work of the app stopped: Jobs', 'GitHub could not be read'])
    expect(inbox.count).toBe(3)
    expect(rows({ timers: [{ ...timer, lastAt: before(2) }] })).toEqual([])
  })

  it('a machine whose VPN is down is one card that says the database cannot be reached, gone once it is back', () => {
    const down = { id: 'mac', name: 'anchor-mac', since: before(12) }
    const [card] = rows({ vpnDown: [down] })
    expect(card).toMatchObject({ key: 'vpn:mac', rule: 'machine', bucket: 'blocked', title: "anchor-mac cannot reach the database: the VPN is off", since: before(12), signature: `machine|${before(12)}` })
    expect(card.detail).toContain('Connect the VPN (OpenVPN Connect) on anchor-mac')
    expect(rows({ vpnDown: [down, down] })).toHaveLength(1)
    expect(rows({ vpnDown: [] })).toEqual([])
  })
})

describe('new for you', () => {
  it('teammates’ requests and comments, rules, the fold audit, notes', () => {
    const go = { label: 'Go', kind: 'open' as const, href: '?' }
    const found = rows({
      reviewRequests: [{ repo: REPO, number: 14810, title: 'Vendor export [ANCR-9200]', author: 'dana-dev', at: before(100), lines: 24 }],
      comments: [{ repo: REPO, number: 10, by: 'omer', text: 'nice', at: before(90) }],
      ruleProposals: [{ id: 'r1', wish: 'wrap errors', times: 3, prs: [1, 2], at: before(80), yes: go, no: go }],
      foldAudit: { repo: REPO, number: 11, step: 'moved types', at: before(70), check: go },
      toolNotes: [{ text: 'too slow', createdAt: before(60) }],
    })
    expect(found.map((row) => row.title)).toEqual(['Review requested by dana-dev · #14810', 'omer commented · #10', 'Make it a rule?', 'Check one folded step · #11', '1 new note · about this app'])
    expect(found.every((row) => row.bucket === 'new')).toBe(true)
  })

  it('a run that failed or could not run is news, a check that found the bug still there is yours', () => {
    const fix = job({ id: 'f1', kind: 'fix', seen: true, result: { prUrl: 'https://github.com/anchor-g/mono/pull/14790' } })
    const check = (fixed: boolean | null) => job({ id: 'v1', kind: 'verify', input: { bugs: 'ANCR-9', pr: '14790' }, result: { fixed, detail: 'demo was down' } })
    expect(only({ jobs: [job({ state: 'failed', answer: 'no login' })] })).toMatchObject({ title: 'Claude could not finish · ANCR-9', bucket: 'new' })
    expect(only({ jobs: [fix, check(null)] })).toMatchObject({ title: 'Check on demo could not run · ANCR-9', bucket: 'new' })
    expect(only({ jobs: [fix, check(false)] })).toMatchObject({ title: 'Check on demo failed · ANCR-9', bucket: 'blocked' })
    expect(only({ jobs: [job({ kind: 'monitor', subject: 'ANCR-1', state: 'failed', answer: 'timed out' })] })).toMatchObject({ rule: 'failed-step', bucket: 'new' })
    expect(only({ work: [work({ questions: [card('q1', 'Which one?')] })] })).toMatchObject({ title: expect.stringContaining('Question from Claude'), bucket: 'blocked' })
  })

  it('a failed run counts until a later run of the same kind works, whatever state the ticket is in', () => {
    const done = { id: 'ANCR-1', title: 'A feature', state: 'Done', stateType: 'completed', url: '', prs: [] }
    const doneProject = [project([], { reopened: true, tickets: [done] })]
    const monitor = (extra: Partial<Job>) => job({ kind: 'monitor', subject: 'ANCR-1', input: {}, ...extra })
    const failed = monitor({ id: 'm1', state: 'failed', answer: 'System is going down', createdAt: before(300), startedAt: before(300), finishedAt: before(290) })
    const healthy = monitor({ id: 'm2', result: { verdict: 'healthy', needs: [] }, createdAt: before(200), startedAt: before(200), finishedAt: before(190) })
    expect(rows({ projects: doneProject, jobs: [failed] })).toMatchObject([{ title: expect.stringContaining('Claude could not finish · A feature'), rule: 'failed-step', bucket: 'new', secondary: [{ label: 'Try again' }, { label: 'Seen' }] }])
    expect(rows({ projects: doneProject, jobs: [failed, healthy] })).toEqual([])
    expect(rows({ projects: doneProject, jobs: [failed, { ...healthy, seen: true }] })).toEqual([])
    expect(rows({ projects: doneProject, jobs: [monitor({ result: { verdict: 'needs you', needs: ['a loose end'] } })] })).toMatchObject([{ title: expect.stringContaining('The check in production needs you'), bucket: 'blocked' }])
  })

  it('a build whose answer could not be read is news until a later run on the same bug moves it on, and offers no Try again', () => {
    const unreadable = job({ id: 'i1', kind: 'implement', subject: 'ANCR-9', input: {}, createdAt: before(300), startedAt: before(300), finishedAt: before(290) })
    const laterCheck = job({ id: 'v1', kind: 'verify', subject: '#14790', input: { bugs: 'ANCR-9', pr: '14790' }, seen: true, result: { fixed: true, detail: 'fixed on demo' }, createdAt: before(100), startedAt: before(100), finishedAt: before(90) })
    expect(rows({ jobs: [unreadable, laterCheck] })).toEqual([])
    expect(rows({ jobs: [unreadable, { ...laterCheck, state: 'running', result: null }] })).toEqual([])
    expect(only({ jobs: [unreadable, { ...laterCheck, input: { bugs: 'ANCR-8', pr: '14790' } }] })).toMatchObject({ key: 'job:i1' })
    expect(only({ jobs: [unreadable, { ...laterCheck, createdAt: before(400), startedAt: before(400), finishedAt: before(390) }] })).toMatchObject({ key: 'job:i1' })
    const row = only({ jobs: [unreadable] })
    expect(row).toMatchObject({ rule: 'failed-step', bucket: 'new', detail: 'Build a ticket: the app could not read its answer' })
    expect([row.primary, ...row.secondary].map((action) => action.label)).toEqual(['Open', 'Seen'])
  })

  it('offers Try again only on a run that failed', () => {
    const failed = job({ id: 'i1', kind: 'implement', subject: 'ANCR-9', input: {}, state: 'failed', answer: 'no login' })
    expect([only({ jobs: [failed] }).primary, ...only({ jobs: [failed] }).secondary].map((action) => action.label)).toEqual(['Open', 'Try again', 'Seen'])
    const retries = rows({ jobs: [job({ id: 'b1', state: 'done', kind: 'fix' }), job({ id: 'm1', kind: 'monitor', subject: 'ANCR-1', input: {} })] })
    expect(retries.flatMap((found) => [found.primary, ...found.secondary]).filter((action) => action.request?.path === '/api/agents/retry')).toEqual([])
  })

  it('a run tried again counts from when it ran, not from when it was first queued', () => {
    const monitor = (extra: Partial<Job>) => job({ kind: 'monitor', subject: 'ANCR-1', input: {}, ...extra })
    const retriedAndHealthy = monitor({ id: 'm1', result: { verdict: 'healthy', needs: [] }, createdAt: before(300), startedAt: before(100), finishedAt: before(90) })
    const failedInBetween = monitor({ id: 'm2', state: 'failed', answer: 'timed out', createdAt: before(200), startedAt: before(200), finishedAt: before(190) })
    expect(rows({ jobs: [retriedAndHealthy, failedInBetween] })).toEqual([])
    const retriedAndFailed = monitor({ id: 'm1', state: 'failed', answer: 'timed out', createdAt: before(300), startedAt: before(100), finishedAt: before(90) })
    const healthyInBetween = monitor({ id: 'm2', result: { verdict: 'healthy', needs: [] }, createdAt: before(200), startedAt: before(200), finishedAt: before(190) })
    expect(rows({ jobs: [retriedAndFailed, healthyInBetween] })).toMatchObject([{ key: 'job:m1', rule: 'failed-step', bucket: 'new' }])
  })

  it('a failed conversation run is quiet once a later one on the same subject answered', () => {
    const chat = (extra: Partial<Job>) => job({ kind: 'chat', subject: 'ANCR-9', input: { bug: 'ANCR-9', message: 'is it on?' }, ...extra })
    const failed = chat({ id: 'c1', state: 'failed', answer: 'limit reached', createdAt: before(300), startedAt: before(300), finishedAt: before(290) })
    expect(rows({ jobs: [failed] })).toMatchObject([{ key: 'job:c1', rule: 'failed-step', bucket: 'new' }])
    expect(rows({ jobs: [failed, chat({ id: 'c2', createdAt: before(200), startedAt: before(200), finishedAt: before(190) })] })).toEqual([])
    expect(rows({ jobs: [failed, chat({ id: 'c2', subject: 'ANCR-10', createdAt: before(200), startedAt: before(200), finishedAt: before(190) })] })).toMatchObject([{ key: 'job:c1' }])
  })

  it('a check on demo that could not run is quiet once a later check ran, or once the bug is closed', () => {
    const open = { id: 'ANCR-9', title: 'Rounding', state: 'In Review', stateType: 'started', url: '', prs: [] }
    const withBug = (bug: typeof open) => [project([], { tickets: [project([]).tickets[0], bug] })]
    const fix = job({ id: 'f1', kind: 'fix', seen: true, result: { prUrl: 'https://github.com/anchor-g/mono/pull/14790' }, createdAt: before(400), startedAt: before(400), finishedAt: before(390) })
    const check = (key: string, fixed: boolean | null, at: number) => job({ id: key, kind: 'verify', input: { bugs: 'ANCR-9', pr: '14790' }, result: { fixed, detail: 'demo was down' }, createdAt: before(at), startedAt: before(at), finishedAt: before(at - 5) })
    expect(rows({ projects: withBug(open), jobs: [fix, check('v1', null, 300)] })).toMatchObject([{ title: expect.stringContaining('Check on demo could not run · Rounding'), bucket: 'new' }])
    expect(rows({ projects: withBug(open), jobs: [fix, check('v1', null, 300), check('v2', true, 200)] })).toEqual([])
    expect(rows({ projects: withBug({ ...open, state: 'Canceled', stateType: 'canceled' }), jobs: [fix, check('v1', null, 300)] })).toEqual([])
    expect(rows({ projects: withBug({ ...open, state: 'Done', stateType: 'completed' }), jobs: [fix, check('v1', null, 300)] })).toEqual([])
    expect(rows({ projects: withBug({ ...open, state: 'Done', stateType: 'completed' }), jobs: [fix, { ...check('v1', null, 300), state: 'failed', result: null, answer: 'no login' }] })).toEqual([])
    expect(rows({ projects: withBug({ ...open, state: 'Done', stateType: 'completed' }), jobs: [fix, check('v1', false, 300)] })).toMatchObject([{ title: expect.stringContaining('Check on demo failed · Rounding') }])
    expect(rows({ projects: withBug({ ...open, state: 'Ready for QA', stateType: 'started' }), jobs: [fix, check('v1', null, 300)] })).toMatchObject([{ title: expect.stringContaining('Check on demo could not run') }])
  })

  it('any other failed run on a closed bug still says so', () => {
    const canceled = { id: 'ANCR-9', title: 'Rounding', state: 'Canceled', stateType: 'canceled', url: '', prs: [] }
    expect(rows({ projects: [project([], { tickets: [project([]).tickets[0], canceled] })], jobs: [job({ kind: 'fix', state: 'failed', answer: 'no login' })] })).toMatchObject([{ rule: 'failed-step', bucket: 'new' }])
  })

  it('a failed step is quiet once the item ran a step again and it worked', () => {
    expect(only({ work: [work({ step: step('understand', 'error', 'timed out') })] })).toMatchObject({ rule: 'failed-step', bucket: 'new' })
    expect(rows({ work: [work({ step: step('understand', 'running') })] })).toEqual([])
    expect(rows({ work: [work({ step: step('understand', 'done') })] }).filter((row) => row.rule === 'failed-step')).toEqual([])
  })

  it('new bugs: from Linear once, from Slack until they are investigated, from a dev test until they have a ticket', () => {
    const bug = { ticket: 'ANCR-9', project: 'ANCR-1', title: 'Late fee rounding', firstSeenAt: before(30), isNew: true, auto: false, held: false, prs: [] }
    expect(only({ bugs: [bug, { ...bug, project: 'ANCR-2', firstSeenAt: before(10) }] })).toMatchObject({ rule: 'new-bug', item: 'bug:ANCR-9', project: 'ANCR-1', title: 'New bug · Late fee rounding', detail: 'Nobody looked into it yet' })
    expect(only({ bugs: [bug], jobs: [job({ seen: true, result: { area: 'backend', sure: true, summary: 's' } })] }).detail).toBe('Claude looked into it: backend, sure of the cause · Claude has a suggestion')
    expect(rows({ bugs: [bug], jobs: [job({ result: { area: 'backend', sure: false, summary: 's' } })] }).map((row) => row.what)).toEqual(['Claude is not sure'])
    const link = 'https://sandbox.slack.com/archives/C2/p1700000000000300'
    const alert = { channel: '#production', link, at: before(20), title: 'PDF render failed', source: 'sentry' as const, handled: false }
    expect(only({ alerts: [alert] })).toMatchObject({ title: 'New bug from Slack · PDF render failed', item: 'bug:alert:C2:1700000000.000300' })
    expect(only({ alerts: [alert], work: [work({ kind: 'alert', ticket: null, title: 'PDF', links: [{ url: link, kind: 'slack', addedAt: NOW, sentAt: null }], running: true })] })).toMatchObject({ detail: 'no ticket yet · Claude looks into it on dev-vm', tone: 'moving' })
    const report = job({ id: 'dt', kind: 'devtest', subject: 'the project', seen: true, result: { passed: 1, failed: 1, cases: [], bugs: [{ title: 'Blank page', area: 'frontend', sure: true }], questions: [] } })
    expect(only({ jobs: [report] })).toMatchObject({ rule: 'new-bug', item: 'bug:dt:dt:0', title: 'New bug from the test on demo · Blank page' })
  })

  it('an improvement request and an answer in a conversation', () => {
    const request = { id: 'I-1', title: 'Show the reason', detail: '', link: '', status: 'todo' as const, ignored: false, news: 'new' as const, update: '', firstSeenAt: NOW, updatedAt: NOW, research: null, researchedAt: null, prUrl: null }
    expect(only({ projects: [project([])], improvements: { 'ANCR-1': [request] } })).toMatchObject({ rule: 'improvement', bucket: 'new', item: 'task:imp:ANCR-1:I-1' })
    expect(only({ conversations: [{ ticket: 'ANCR-1', running: false, messages: [{ role: 'claude', text: 'Done.', at: before(3) }] }] })).toMatchObject({ rule: 'answer', bucket: 'new' })
  })
})

describe('the whole Inbox', () => {
  it('sorts by what each row blocks, then by age', () => {
    const projects = [project([pr(10, 'ready'), child(11, 10), pr(20, 'ready'), child(21, 20), child(22, 21), pr(30, 'ready'), child(31, 30)])]
    const found = inboxOf(facts({ projects, prSince: { [id(10)]: before(10), [id(30)]: before(99) } }))
    expect(found.blocked.map((row) => row.pr?.number)).toEqual([20, 30, 10])
    expect(found.count).toBe(3)
  })

  it('a healthy production check is news, one that needs you blocks', () => {
    const check = (id: string, verdict: string) => ({ id, ticket: 'ANCR-1', kind: 'monitor' as const, subject: 'production', input: {}, state: 'done' as const, by: 'app' as const, createdAt: before(5), startedAt: before(5), finishedAt: before(4), result: { released: true, verdict, summary: 'Numbers', needs: ['Open the flag', 'Tell QA'] }, answer: '', seen: false })
    const healthy = inboxOf(facts({ projects: [project([])], jobs: [check('a', 'healthy')] }))
    expect([healthy.count, healthy.fresh.map((row) => row.detail)]).toEqual([0, ['Open the flag · and 1 more']])
    expect(inboxOf(facts({ projects: [project([])], jobs: [check('b', 'needs you')] })).count).toBe(1)
  })

  it('work that waits for somebody is quiet, and counted', () => {
    const wait: Wait = { ticket: 'ANCR-1', reason: 'r', thread: null, since: before(10), until: before(-999), state: 'waiting', checkedAt: null, reply: null, ping: null, pingSentAt: null }
    const inbox = inboxOf(facts({ projects: [project([pr(10, 'ready'), pr(11, 'approved')])], waits: [wait], queue: [queued(11, { state: 'stopped' })] }))
    expect(inbox.blocked.map((row) => row.rule)).toEqual(['merge-stopped'])
    expect(inbox.later.waiting.map((row) => row.pr?.number)).toEqual([10])
  })

  it('leaves out finished projects', () => {
    const finished = project([pr(10, 'ready')], { tickets: [{ id: 'ANCR-1', title: '', state: 'Done', stateType: 'completed', url: '', prs: [] }] })
    expect(rows({ projects: [finished] })).toEqual([])
  })

  it('reads a 48-PR stack: one row per PR you can act on', () => {
    const prs = Array.from({ length: 48 }, (_, at) => pr(100 + at, at === 0 ? 'ready' : 'waiting', { parent: at === 0 ? null : 99 + at }))
    expect(only({ projects: [project(prs)] }).title).toBe('Ready to review · #100 · blocks 47 PRs')
  })

  it('says how long a review takes in round numbers', () => expect([10, 100, 412, 600, 2000].map(reviewMinutes)).toEqual(['~2 min review', '~10 min review', '~30 min review', '~40 min review', '~2 h review']))
})

describe('where a row belongs', () => {
  const ticket = (key: string, title: string, parent: string | null = 'ANCR-1') => ({ id: key, title, state: 'Todo', stateType: 'unstarted', url: '', prs: [], parent })
  const returns = project([pr(10, 'ready', { title: 'Emails [ANCR-2]' })], { title: 'Returns', tickets: [ticket('ANCR-1', 'Returns', null), ticket('ANCR-2', 'Return emails')] })
  const where = (row: InboxRow) => [row.project, row.place.project?.name, row.place.sub?.id, row.place.sub?.name]

  it('a PR and a bug of a sub-ticket are in the project, with both names', () => {
    expect(where(only({ projects: [returns] }))).toEqual(['ANCR-1', 'Returns', 'ANCR-2', 'Return emails'])
    const failed = job({ ticket: 'ANCR-1', subject: 'ANCR-2', input: { bug: 'ANCR-2' }, state: 'failed', answer: 'x' })
    const row = only({ projects: [project([], { title: 'Returns', tickets: returns.tickets })], jobs: [failed] })
    expect([row.title, ...where(row)]).toEqual(['Claude could not finish · Return emails', 'ANCR-1', 'Returns', 'ANCR-2', 'Return emails'])
  })

  it('the ticket of an alert goes under its parent, and is a project of its own without one', () => {
    const alert = work({ kind: 'alert', ticket: 'ANCR-9078', title: 'QuickBooks sync stuck', step: step('investigate', 'error', 'x') })
    const row = only({ projects: [project([], { title: 'Returns' })], work: [alert] })
    expect([row.title, ...where(row)]).toEqual(['Claude could not finish · QuickBooks sync stuck', 'ANCR-9078', 'QuickBooks sync stuck', undefined, undefined])
    const under = only({ projects: [project([], { title: 'Returns' })], work: [alert], families: { 'ANCR-9078': { title: 'Sync', parents: [{ id: 'ANCR-1', title: 'Returns' }] } } })
    expect(where(under)).toEqual(['ANCR-1', 'Returns', 'ANCR-9078', 'Sync'])
  })

  it('work you put under a project goes under it', () => {
    const placed = work({ kind: 'alert', ticket: null, project: 'ANCR-1', title: 'Import column', step: step('investigate', 'error', 'x') })
    const row = only({ projects: [project([], { title: 'Returns' })], work: [placed] })
    expect([row.project, ...where(row)]).toEqual(['ANCR-1', 'ANCR-1', 'Returns', undefined, undefined])
  })

  it('a loose PR goes under the parent Linear names', () => {
    const row = only({ loosePrs: [pr(14860, 'ready')], projects: [project([])], prTickets: { [id(14860)]: 'ANCR-9365' }, families: { 'ANCR-9365': { title: 'Unvoid', parents: [{ id: 'ANCR-9070', title: 'Void bugs' }] } } })
    expect(where(row)).toEqual(['ANCR-9070', 'Void bugs', 'ANCR-9365', 'Unvoid'])
  })

  it('asks Linear only about tickets no project lists', () => {
    const asked = strangeTickets({ projects: [returns], work: [work({ kind: 'alert', ticket: 'ANCR-9078' }), work({ ticket: null, title: 'ANCR-9070 Split the list' }), work({ ticket: 'ANCR-7', archived: true })], alerts: [{ channel: '#p', link: 'l', at: NOW, title: 'SCOUT-4 is down', source: 'sentry', handled: false }], sessions: [], waits: [], prTickets: { a: 'ANCR-2', b: 'ANCR-9365' } })
    expect(asked).toEqual(['ANCR-9365', 'ANCR-9078', 'ANCR-9070'])
  })

  it('waiting on a sub-ticket quiets its PRs too', () => {
    const wait: Wait = { ticket: 'ANCR-2', reason: 'r', thread: null, since: before(10), until: before(-999), state: 'waiting', checkedAt: null, reply: null, ping: null, pingSentAt: null }
    expect(inboxOf(facts({ projects: [returns], waits: [wait] })).later.waiting.map((row) => row.pr?.number)).toEqual([10])
  })

  it('waiting on a project that is also a sub-ticket of another quiets what is under it', () => {
    const wait: Wait = { ticket: 'ANCR-2', reason: 'r', thread: null, since: before(10), until: before(-999), state: 'waiting', checkedAt: null, reply: null, ping: null, pingSentAt: null }
    const inner = project([pr(20, 'ready', { tickets: ['ANCR-3'], title: 'Leaf [ANCR-3]' })], { ticket: 'ANCR-2', title: 'Return emails', tickets: [ticket('ANCR-2', 'Return emails', null), ticket('ANCR-3', 'Leaf')] })
    const inbox = inboxOf(facts({ projects: [returns, inner], waits: [wait] }))
    expect(inbox.later.waiting.map((row) => row.pr?.number).sort()).toEqual([10, 20])
  })

  it('45 projects and more than 200 rows: every row has its project, and the choices add up to the counts', () => {
    const projects = Array.from({ length: 45 }, (_, at) => {
      const key = `ANCR-${1000 + at * 20}`
      const subs = Array.from({ length: 5 + (at % 10) }, (_sub, n) => ticket(`ANCR-${1001 + at * 20 + n}`, `Part ${n + 1} of ${at + 1}`, key))
      const prs = subs.map((sub, n) => pr(at * 100 + n, 'ready', { title: `Work ${n} [${sub.id}]` }))
      return project([...prs, ...(at % 3 === 0 ? [child(at * 100 + 50, at * 100)] : [])], { ticket: key, title: `Feature ${at + 1}`, tickets: [ticket(key, `Feature ${at + 1}`, null), ...subs] })
    })
    const inbox = inboxOf(facts({ projects }))
    const all = [...inbox.blocked, ...inbox.fresh]
    expect(all.length).toBeGreaterThan(200)
    for (const row of all) expect(projects.find((entry) => entry.ticket === row.project)?.prs.some((entry) => entry.number === row.pr?.number)).toBe(true)
    expect(all.every((row) => row.place.project?.name.startsWith('Feature ') && row.place.sub?.name.startsWith('Part '))).toBe(true)
    const choices = projectChoices(inbox.blocked, inbox.fresh)
    expect(choices).toHaveLength(45)
    const total = { blocked: choices.reduce((sum, choice) => sum + choice.blocked, 0), fresh: choices.reduce((sum, choice) => sum + choice.fresh, 0) }
    expect(total).toEqual({ blocked: inbox.count, fresh: inbox.fresh.length })
    expect(headerText(total, total, false)).toBe(`${inbox.count} need you · ${inbox.fresh.length} new`)
  })
})
