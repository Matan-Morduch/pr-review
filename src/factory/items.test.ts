import { opensUnknownPr, outsidePrs, saysPreparing } from './outsidePrs'
import { describe, expect, test } from 'vitest'
import { bugSubject } from '../hub/devtest'
import type { HubPr, HubProject, HubTicket } from '../hub/hub'
import type { Job } from '../hub/jobs'
import { emptyWork, type Slice } from '../work/work'
import { approvePlan, markPart, REVIEW_PARTS } from '../work/planReview'
import { EMPTY_WORLD, findingsOf, type WorkFacts, type World } from './itemWorld'
import { findingOfAlert, findingOfJob } from './itemBug'
import { readItems } from './items'
import { askedByNext, questionCards } from './item/openQuestion'
import { nextStepOf, startableSlices } from './itemWork'
import { featureLeftAlone, openFixes, wholeFeatureDone } from './itemFeature'

const NOW = Date.parse('2026-12-13T12:00:00.000Z')
const HOUR = 60 * 60 * 1000
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString()
const REPO = 'acme/app'

const pr = (number: number, over: Partial<HubPr> = {}): HubPr => ({ repo: REPO, number, title: `S${number} Part ${number} [AB-1]`, url: `https://github.com/${REPO}/pull/${number}`, author: 'me', state: 'open', draft: false, baseRef: 'master', headRef: `b${number}`, headSha: 'x', additions: 10, deletions: 2, mergedAt: null, tickets: ['AB-1'], parent: null, status: 'ready', detail: '', behindParent: false, hasSession: true, ...over })
const merged = (number: number, hours: number, over: Partial<HubPr> = {}) => pr(number, { state: 'merged', status: 'merged', mergedAt: ago(hours), ...over })
const ticket = (id: string, over: Partial<HubTicket> = {}): HubTicket => ({ id, title: `Title of ${id}`, state: 'In Progress', stateType: 'started', url: '', prs: [], assignee: 'me', ...over })
const project = (prs: HubPr[], tickets: HubTicket[] = [], id = 'AB-1'): HubProject => ({ ticket: id, title: `Title of ${id}`, url: '', tickets: [ticket(id), ...tickets], prs, teamPrs: [], error: null })
const work = (over: Partial<WorkFacts>): WorkFacts => ({ ...emptyWork('w-aaaaaaaa', 'ticket', 'vm', ago(50)), ticket: 'AB-1', running: false, teamRunning: false, machineName: 'vm', sessionsOpening: [], started: true, updatedAt: ago(1), ...over })
const job = (over: Partial<Job>): Job => ({ id: 'j1', ticket: 'AB-1', kind: 'investigate', subject: 'AB-9', input: {}, state: 'done', by: 'app', createdAt: ago(3), startedAt: ago(3), finishedAt: ago(2), result: null, answer: '', seen: false, ...over })
const world = (over: Partial<World>): World => ({ ...EMPTY_WORLD, now: NOW, viewer: 'me', ...over })
const facts = (over = {}) => ({ settings: { fullstack: 'Dana Front', slackChannel: null, readChannels: [], auto: true }, bugs: [], known: {}, holds: {}, ...over })
const item = (over: Partial<World>, id = 'feature:AB-1') => {
  const found = readItems(world(over)).detail(id)
  if (!found) throw new Error(`no ${id}`)
  return found
}
const openRows = (found: ReturnType<typeof item>) => {
  const counts: Record<string, number> = {}
  for (const row of found.rows) if (row.stage !== 'done') counts[row.stage] = (counts[row.stage] ?? 0) + 1
  return counts
}

const seven = [
  merged(1, 5),
  pr(2, { parent: 1, status: 'queued' }),
  pr(3, { parent: 2, status: 'asks', detail: 'Claude asked 1 question' }),
  pr(4, { parent: 3, behindParent: true, status: 'waiting' }),
  pr(5, { parent: 4, status: 'waiting' }),
  pr(6, { parent: 3, status: 'review' }),
  pr(7, { parent: 6, status: 'waiting', draft: true }),
]

describe('a stack of 7', () => {
  const found = item({ projects: [project(seven)] })

  test('the list says where each PR is, and the feature sits at its earliest unfinished stage', () => {
    expect(openRows(found)).toEqual({ review: 5, ship: 1, verify: 1 })
    expect(found.stage).toBe('review')
  })

  test('the bar shows eight phases without numbers, and a phase ahead looks untouched', () => {
    expect(found.track.map((step) => step.label)).toEqual(['Understand', 'Decide', 'Plan', 'Build', 'Review', 'Ship', 'Verify', 'Close'])
    expect(found.track.map((step) => step.state)).toEqual(['passed', 'passed', 'passed', 'passed', 'current', 'todo', 'todo', 'todo'])
    expect(found.track.some((step) => 'count' in step)).toBe(false)
  })

  test('Next is the most blocking child', () => {
    expect(found.next.text).toBe('Next: you, answer Claude on Part 3 #3 · blocks 4')
    expect(found.next.action).toEqual({ label: 'Answer', do: 'open', href: '?pr=acme%2Fapp%233' })
    expect(found.next.sub).toContain('1 merged · 1 merging')
  })

  test('rows follow the tree, with one status each', () => {
    expect(found.rows.map((row) => [row.label, row.depth, row.statusText])).toEqual([
      ['Part 1', 0, 'Verify'],
      ['Part 2', 1, 'Merging'],
      ['Part 3', 2, 'Question'],
      ['Part 4', 3, 'Waiting'],
      ['Part 5', 4, 'Waiting'],
      ['Part 6', 3, 'In review'],
      ['Part 7', 4, 'Waiting'],
    ])
    expect(found.rows[3]).toMatchObject({ behind: true, tone: 'stopped', detail: 'needs an update · waits for #3' })
    expect(found.rows[0].title).toBe('Part 1')
  })

  test('it says which PRs do not need each other', () => {
    expect(found.independent).toEqual([[`pr:${REPO}#4`, `pr:${REPO}#6`]])
  })

  test('the bar is the stack at a glance', () => {
    expect(found.bar).toEqual([
      { tone: 'done', count: 1 },
      { tone: 'moving', count: 1 },
      { tone: 'you', count: 2 },
      { tone: 'stopped', count: 1 },
      { tone: 'waiting', count: 2 },
    ])
  })

  test('the PRs of its bugs count too, as in the sidebar; closed ones do not', () => {
    const extra = [{ ...seven[0], number: 80, bug: true }, { ...seven[0], number: 81, state: 'closed' as const, status: 'closed' as const, bug: true }]
    const view = item({ projects: [project([...seven, ...extra])] })
    expect(view.rows).toHaveLength(7)
    expect(view.prCount).toBe(8)
    expect(view.bar[0]).toEqual({ tone: 'done', count: 2 })
  })

  test('behind its parent: the plan names each step', () => {
    expect(found.behind?.plan.map((step) => [step.label, step.onto])).toEqual([
      ['Part 4 #4', 'Part 3 #3'],
      ['Part 5 #5', 'Part 4 #4'],
    ])
  })

  test('a PR on a merged one is not called behind its parent', () => {
    const onMerged = seven.map((entry) => (entry.number === 2 ? { ...entry, status: 'ready' as const, onMergedParent: true } : { ...entry, behindParent: false }))
    expect(item({ projects: [project(onMerged)] }).behind?.plan[0]).toMatchObject({ label: 'Part 2 #2', merged: true })
    expect(found.behind?.plan[0].merged).toBe(false)
  })

  test('a PR still holding the commits of its merged parent: Next asks to restack it and says the diff repeats the parent', () => {
    const squashed = [merged(1, 1), pr(2, { parent: 1, status: 'review', onMergedParent: true, draft: true })]
    const next = item({ projects: [project(squashed)] }).next
    expect(next).toMatchObject({ who: 'you', text: 'Next: you, update Part 2 #2 to master (Part 1 #1 is merged)', action: { label: 'Update…', do: 'update-stack' } })
    expect(next.sub).toContain("Part 2 still shows the changes of Part 1.")
  })

  test('with Autopilot set to restack by itself, Next says the app does it', () => {
    const squashed = [merged(1, 1), pr(2, { parent: 1, status: 'review', onMergedParent: true })]
    const by = (auto: boolean, level: 'self' | 'ask') => item({ projects: [project(squashed)], automation: { 'AB-1': facts({ settings: { fullstack: null, slackChannel: null, readChannels: [], auto } }) }, restack: { 'AB-1': level } }).next
    expect(by(true, 'self')).toMatchObject({ who: 'app', text: 'Next by itself: update Part 2 #2 to master (Part 1 #1 is merged)' })
    expect(by(true, 'self').sub).toContain('Part 2 still shows the changes of Part 1.')
    expect(by(true, 'ask').text).toBe('Next: you, update Part 2 #2 to master (Part 1 #1 is merged)')
    expect(by(false, 'self').text).toBe('Next: you, update Part 2 #2 to master (Part 1 #1 is merged)')
  })

  test('the stack and the fixes of its bugs together are the PRs the sidebar counts', () => {
    const withFix = [...seven, pr(8, { bug: true, tickets: ['AB-9'] })]
    const both = item({ projects: [project(withFix, [ticket('AB-9', { bug: true })])] })
    expect([both.rows.length, both.fixPrs]).toEqual([7, 1])
  })

  test('a PR in the merge queue is brought up to date by the queue', () => {
    const queued = seven.map((entry) => (entry.number === 2 ? { ...entry, onMergedParent: true } : entry))
    const plan = item({ projects: [project(queued)] })
    expect(plan.behind?.plan.map((step) => step.number)).toEqual([4, 5])
    expect(plan.rows[1]).toMatchObject({ statusText: 'Merging', behind: false })
  })

  test('once nothing is asked, updating the stack comes before a plain review', () => {
    const calm = seven.map((entry) => (entry.number === 3 ? { ...entry, status: 'review' as const } : entry))
    expect(item({ projects: [project(calm)] }).next).toMatchObject({ text: 'Next: you, update the stack · Part 4 #4 needs the newest Part 3 #3', action: { do: 'update-stack' } })
    const fresh = calm.map((entry) => ({ ...entry, behindParent: false }))
    expect(item({ projects: [project(fresh)] }).next.text).toBe('Next: you, finish the review of Part 3 #3 · blocks 4')
  })

  test('a stopped merge beats everything that is later in the stack', () => {
    const stopped = item({ projects: [project([pr(1, { status: 'approved' }), pr(2, { parent: 1, status: 'review' })])], queue: [{ key: `${REPO}#1`, number: 1, state: 'stopped', needsYou: true, note: 'needs a decision' }] })
    expect(stopped.next).toMatchObject({ who: 'you', tone: 'stopped', text: 'Next: you, resolve the merge of Part 1 #1 · blocks 1', action: { label: 'Resolve' } })
    expect(openRows(stopped)).toEqual({ review: 1, ship: 1 })
  })
})

describe('a stack of 48', () => {
  const big = Array.from({ length: 48 }, (_, at) => (at < 46 ? merged(at + 1, 60 + at, { title: `Part ${at + 1}` }) : pr(at + 1, { title: `Part ${at + 1}`, status: at === 46 ? 'queued' : 'waiting', parent: at === 46 ? null : 47 })))

  test('old merges are finished, so only the open PRs have a phase', () => {
    const found = item({ projects: [project(big)] })
    expect(openRows(found)).toEqual({ review: 1, ship: 1 })
    expect(found.next.text).toBe('Next by itself: merge #47')
    expect(found.next.sub).toBe('46 merged · 1 merging')
    expect(found.rows).toHaveLength(48)
  })

  test('reading fifty of them is quick', () => {
    const many = Array.from({ length: 50 }, (_, at) => project(big.map((entry) => ({ ...entry, number: entry.number + at * 100, parent: entry.parent === null ? null : entry.parent + at * 100 })), [], `AB-${at + 1}`))
    const start = performance.now()
    expect(readItems(world({ projects: many })).list()).toHaveLength(50)
    expect(performance.now() - start).toBeLessThan(1500)
  })
})

describe('verify and close', () => {
  test('all merged: the next move is the check of the whole feature', () => {
    const found = item({ projects: [project([merged(1, 5), merged(2, 4, { parent: 1 })])] })
    expect(found.stage).toBe('verify')
    expect(found.next).toMatchObject({ text: 'Next: you, test the whole feature on demo', action: { do: 'run-menu' } })
  })

  test('the page stops asking you for the check two weeks after the last merge', () => {
    expect(item({ projects: [project([merged(1, 15 * 24)])] }).next.text).not.toContain('check the whole feature')
  })

  test('a check Autopilot started says so', () => {
    const started = job({ kind: 'devtest', subject: 'AB-1', state: 'queued', action: 'feature-check', createdAt: ago(1), startedAt: null, finishedAt: null })
    const found = item({ projects: [project([merged(1, 5)])], jobs: [started] })
    expect(found.next).toMatchObject({ who: 'app', text: 'Next by itself: test the whole feature on demo', sub: 'Autopilot started it · waiting for its turn · 1 merged' })
    const yours = item({ projects: [project([merged(1, 5)])], jobs: [{ ...started, by: 'you', action: undefined }] })
    expect(yours.next).toMatchObject({ text: 'Next by itself: test the whole feature on demo', sub: 'waiting for its turn · 1 merged' })
  })

  test('a dev test you stopped says so, also once you saw it, with a way to start it again', () => {
    const stopped = job({ kind: 'devtest', subject: 'AB-1', state: 'failed', stopped: true, seen: true, action: 'feature-check', createdAt: ago(1), startedAt: ago(1), finishedAt: ago(0.5) })
    const found = item({ projects: [project([merged(1, 5)])], jobs: [stopped] })
    expect(found.next).toMatchObject({ who: 'you', tone: 'stopped', text: 'Next: you, start the test on demo again: you stopped it', sub: 'What Claude did is kept · 1 merged', action: { do: 'run-menu' }, more: [{ label: 'Try again', do: 'retry', data: { job: stopped.id } }] })
    expect(item({ projects: [project([merged(1, 15 * 24)])], jobs: [stopped] }).next.text).not.toContain('you stopped it')
  })

  test('a dev test after the last merge checks every PR', () => {
    const report = { passed: 3, failed: 0, cases: [], bugs: [], questions: [] }
    const found = item({ projects: [project([merged(1, 5)])], jobs: [job({ kind: 'devtest', subject: 'AB-1', startedAt: ago(2), result: report })] })
    expect(found.rows[0]).toMatchObject({ stage: 'done', checked: true })
    expect(item({ projects: [project([merged(1, 5)])] }).rows[0].checked).toBe(false)
    expect(found).toMatchObject({ stage: 'close', next: { text: 'Next: you, close it' } })
  })

  test('its open findings come first', () => {
    const report = { passed: 1, failed: 1, cases: [], bugs: [{ title: 'Blank page', summary: 'x', area: 'frontend', sure: true }], questions: ['Who?'] }
    const found = item({ projects: [project([merged(1, 5)])], jobs: [job({ kind: 'devtest', subject: 'AB-1', startedAt: ago(2), result: report })] })
    expect(found.next).toMatchObject({ text: 'Next: you, go through 1 bug the test on demo found', sub: expect.stringContaining('1 of 2 passed') })
    expect(found.children).toMatchObject([{ id: 'bug:dt:j1:0', title: 'Blank page', stage: 'decide' }])
    const bug = item({ projects: [project([merged(1, 5)])], jobs: [job({ kind: 'devtest', subject: 'AB-1', startedAt: ago(2), result: report })] }, 'bug:dt:j1:0')
    expect(bug).toMatchObject({ project: 'AB-1', next: { action: { do: 'ticket' } } })
  })

  test('its questions ask you to answer only the ones still open, and none once each is answered, skipped or asked', () => {
    const report = { passed: 14, failed: 1, cases: [], bugs: [], questions: ['Who?', 'When?', 'Where?'] }
    const over = { projects: [project([merged(1, 5)])], jobs: [job({ kind: 'devtest', subject: 'AB-1', startedAt: ago(2), result: report })] }
    expect(item(over).next).toMatchObject({ text: 'Next: you, answer 3 questions from the test on demo', action: { label: 'Open the report' } })
    const mark = (question: string, state: 'answered' | 'skipped' | 'asked') => ({ project: 'AB-1', job: 'j1', question, state, at: ago(1) })
    expect(item({ ...over, devtestQuestions: [mark('Who?', 'answered'), mark('When?', 'skipped')] }).next.text).toBe('Next: you, answer 1 question from the test on demo')
    const settled = item({ ...over, devtestQuestions: [mark('Who?', 'answered'), mark('When?', 'skipped'), mark('Where?', 'asked')] }).next.text
    expect(settled).not.toContain('question')
    expect(settled).not.toContain('ask product')
  })

  test('a feature with an open fix says that one test after it is enough, and Autopilot waits for it', () => {
    const open = project([merged(1, 5), pr(2, { bug: true })])
    expect(openFixes(open, [])).toEqual(['#2'])
    const fixing = [{ ...job({ kind: 'fix', state: 'running', subject: 'AB-9' }) }, { ...job({ id: 'j2', kind: 'fix', state: 'done', subject: 'AB-8' }) }, { ...job({ id: 'j3', kind: 'investigate', state: 'running' }) }]
    expect(openFixes(project([merged(1, 5), pr(3, { repo: 'acme/playwright-e2e' })]), fixing)).toEqual(['the fix of AB-9'])
    const found = item({ projects: [project([merged(1, 5)])], jobs: [job({ kind: 'fix', state: 'running', subject: 'AB-9', startedAt: ago(1), finishedAt: null })] })
    expect(found.next.sub).toContain('better after the fix of AB-9, so one test covers every fix')
  })

  describe('a bug that Claude on the project settled in the chat', () => {
    const report = { passed: 1, failed: 1, cases: [], bugs: [{ title: 'Blank page', summary: 'A blank page', area: 'frontend', sure: true, steps: [] }], questions: [] }
    const over = (settled: object, extra: Partial<Job>[] = [], fix: Partial<HubPr> = { state: 'merged', status: 'merged', mergedAt: ago(1) }): Partial<World> => ({
      projects: [project([merged(1, 5), pr(2, { bug: true, ...fix })])],
      jobs: [job({ kind: 'devtest', subject: 'AB-1', startedAt: ago(2), result: report }), ...extra.map((entry) => job(entry))],
      devtestQuestions: [{ project: 'AB-1', job: 'j1', question: 'Blank page', state: 'settled', at: ago(1), ...settled }],
    })
    const running: Partial<Job> = { id: 'j2', kind: 'devtest', subject: 'AB-1', state: 'running', action: 'feature-check', createdAt: ago(0.5), startedAt: ago(0.5), finishedAt: null }

    test('says where its fix is, and asks for no ticket', () => {
      const found = item(over({ pr: 2 }))
      expect(found.children).toMatchObject([{ id: 'bug:dt:j1:0', stage: 'verify', tone: 'moving', next: 'Fixed in #2 · the next test on demo checks it' }])
      expect(found.next.text).not.toContain('go through')
      expect(readItems(world(over({ pr: 2 }))).list().find((entry) => entry.id === 'bug:dt:j1:0')?.group).toBe('finished')
    })

    test('a fix that is not merged says so, and one closed without merging opens the bug again', () => {
      expect(item(over({ pr: 2 }, [], {})).children[0]).toMatchObject({ stage: 'review', next: 'Fix in #2, not merged yet' })
      expect(item(over({ pr: 2 }, [], { state: 'closed', status: 'closed' as HubPr['status'] })).children[0]).toMatchObject({ stage: 'decide', next: 'Next: you, make a ticket for it' })
    })

    test('while the next test runs it is being checked, and settled without a pull request it is closed', () => {
      const checking = world(over({ pr: 2 }, [running]))
      expect(findingsOf(checking, checking.jobs[0])[0].settled?.words).toBe('Fixed in #2 · checking on demo')
      expect(item(over({ note: 'As designed' })).children[0]).toMatchObject({ stage: 'done', tone: 'done', next: 'Settled: As designed' })
    })
  })

  test('its new ticket has a page before Linear is read again', () => {
    const report = { passed: 1, failed: 1, cases: [], bugs: [{ title: 'Blank page', summary: 'x', area: 'frontend', sure: true }], questions: [] }
    const made = job({ id: 'j2', kind: 'ticket', subject: bugSubject('Blank page'), result: { id: 'AB-77', url: '' } })
    const over = { projects: [project([merged(1, 5)])], jobs: [job({ kind: 'devtest', subject: 'AB-1', startedAt: ago(2), result: report }), made] }
    expect(item(over, 'bug:dt:j1:0')).toMatchObject({ id: 'bug:AB-77', ticket: 'AB-77', project: 'AB-1', title: 'Blank page', next: { text: 'Next by itself: read AB-77 from Linear' } })
  })

  test('a request you are not interested in is archived, so it can be put back', () => {
    const request = { id: 'I-1', title: 'Show the reason', detail: '', link: '', status: 'todo' as const, ignored: true, news: null, update: '', firstSeenAt: ago(9), updatedAt: ago(9), research: null, researchedAt: null, prUrl: null }
    const over = { projects: [project([merged(1, 5)])], improvements: { 'AB-1': [request] } }
    expect(item(over, 'task:imp:AB-1:I-1').group).toBe('archived')
    expect(item(over).children).toEqual([])
  })

  test('a review that blocks PRs comes before findings of the dev test', () => {
    const report = { passed: 1, failed: 1, cases: [], bugs: [{ title: 'Blank page', summary: 'x', area: 'frontend', sure: true }], questions: [] }
    const found = item({ projects: [project([merged(1, 50), pr(2, { parent: 1, status: 'review' }), pr(3, { parent: 2, status: 'waiting' })])], jobs: [job({ kind: 'devtest', subject: 'AB-1', startedAt: ago(40), result: report })] })
    expect(found.next).toMatchObject({ text: 'Next: you, finish the review of Part 2 #2 · blocks 1', sub: expect.stringContaining('+1 more for you') })
  })

  test('a finished parent ticket is finished, and a bug found after you closed it does not open it', () => {
    const done = { ...project([merged(1, 500)]), tickets: [ticket('AB-1', { stateType: 'completed', state: 'Done' })] }
    expect(item({ projects: [done] })).toMatchObject({ stage: 'done', group: 'finished', next: { text: 'Closed', sub: 'AB-1 is Done' } })
    const withBug = (createdAt: string | null, completedAt: string | null, over: Partial<HubProject> = {}) => ({ ...done, tickets: [ticket('AB-1', { stateType: 'completed', state: 'Done', completedAt }), ticket('AB-9', { bug: true, state: 'Todo', stateType: 'unstarted', createdAt })], ...over })
    const archived = { archived: { 'feature:AB-1': ago(70) }, holds: {}, handed: {}, ticks: {}, outcomes: {} }
    for (const createdAt of [null, ago(60), ago(90)]) expect(item({ projects: [withBug(createdAt, ago(70))], marks: archived, automation: { 'AB-1': facts() } })).toMatchObject({ group: 'archived', next: { text: 'Closed' } })
    const group = (project: HubProject) => item({ projects: [project], automation: { 'AB-1': facts() } }).group
    expect(group(withBug(ago(60), ago(70)))).toBe('finished')
    // Open when the ticket was finished: the feature never was over. Without the times it stays as it was.
    expect(group(withBug(ago(90), ago(70)))).toBe('active')
    expect(group(withBug(ago(60), null))).toBe('active')
    // You chose Reopen.
    expect(group(withBug(ago(60), ago(70), { reopened: true }))).toBe('active')
  })

  test('archived is one group, and a hold quiets the item', () => {
    expect(item({ projects: [project(seven)], marks: { archived: { 'feature:AB-1': ago(1) }, holds: {}, handed: {}, ticks: {}, outcomes: {} } }).group).toBe('archived')
    expect(item({ projects: [project(seven)], marks: { archived: {}, holds: { 'feature:AB-1': { why: 'after the release', at: ago(1) } }, handed: {}, ticks: {}, outcomes: {} } }).next).toMatchObject({ who: 'nobody', text: 'On hold: after the release', action: { do: 'end-hold' } })
  })

  test('everything with QA waits on others', () => {
    const found = item({ projects: [project([merged(1, 500)], [ticket('AB-2', { state: 'In QA' })])] })
    expect(found).toMatchObject({ group: 'waiting', next: { who: 'others', text: 'Waiting: AB-2 in QA' } })
  })

  test('a wait quiets a feature until it is answered', () => {
    const wait = { ticket: 'AB-1', reason: 'Product answers 2 questions', thread: null, since: ago(5), until: ago(-50), state: 'waiting' as const, checkedAt: null, reply: null, ping: null, pingSentAt: null }
    const calm = [pr(1, { status: 'review' })]
    expect(item({ projects: [project(calm)], waits: [wait] }).next.text).toBe('Waiting: Product answers 2 questions')
    expect(item({ projects: [project(calm)], waits: [{ ...wait, state: 'answered', reply: { who: 'Noa', at: ago(1), text: 'No', label: 'other' } }] }).next.text).toBe('Next: you, read the answer from Noa')
    const asks = item({ projects: [project([pr(1, { status: 'asks' })])], waits: [wait] }).next
    expect(asks).toMatchObject({ who: 'you', sub: expect.stringContaining('waiting: Product answers 2 questions') })
  })
})

const slices: Slice[] = [
  { id: 'S1', title: 'Model', lane: 'go', dependsOn: [], tasks: 1, summary: '' },
  { id: 'S2', title: 'API', lane: 'go', dependsOn: ['S1'], tasks: 1, summary: '' },
]
const question = { id: 'q1', question: 'Who?', why: '', options: [{ key: '1', label: 'Admins', detail: '' }], recommended: '1', evidence: '', board: null }

describe('a feature before it has PRs', () => {
  const only = (over: Partial<WorkFacts>) => item({ work: [work(over)] })

  test('reading is Understand, and moves by itself', () => {
    expect(only({ running: true, step: { name: 'understand', status: 'running', startedAt: ago(1), finishedAt: null, error: null } })).toMatchObject({ stage: 'understand', next: { who: 'app', text: 'Next by itself: understand it', sub: 'on vm' } })
  })

  test('a question to Claude is no step of its own: the feature stays where it is', () => {
    const asked = only({ specDir: 'specs/1', questions: [question], running: true, step: { name: 'ask', status: 'running', startedAt: ago(0.1), finishedAt: null, error: null } })
    expect(asked).toMatchObject({ stage: 'decide', next: { who: 'you', sub: expect.stringContaining('Claude is answering your question') } })
  })

  test('open cards are Decide, and wait for you', () => {
    const asked = only({ specDir: 'specs/1', questions: [question] })
    expect(asked).toMatchObject({ stage: 'decide', next: { text: 'Next: you, settle 1 question', action: { do: 'answer' } } })
    const answered = only({ specDir: 'specs/1', questions: [question], answers: [{ id: 'q1', choice: '1', own: null, at: ago(1), sentAt: null }] })
    expect(answered.next).toMatchObject({ sub: '1 answered · ready to send', action: { label: 'Write answers (1)', do: 'send-answers' } })
  })

  test('an open audit blocks the build', () => {
    const audits = [{ name: 'risk', status: 'needs-you' as const, note: 'locks the table' }]
    expect(only({ slices, audits, planDecisions: { questions: [question], answers: [] } }).next.text).toBe('Next: you, answer 1 question before building')
    expect(only({ slices, audits }).next.text).toBe('Next: you, answer 1 open check before building')
  })

  test('one Build button, which says how many PRs already wait for a review', () => {
    const other = project([pr(90, { status: 'ready' }), pr(91, { status: 'review' })], [], 'AB-50')
    expect(item({ work: [work({ slices })], projects: [other] }).next).toMatchObject({ text: 'Next: you, review the plan', action: { label: 'Review the plan', do: 'review-plan' } })
    const found = item({ work: [approvePlan(REVIEW_PARTS.reduce((current, part) => markPart(current, part, ago(1)), work({ slices })), ago(1))], projects: [other] })
    expect(found.next).toMatchObject({ text: 'Next: you, start the build', sub: '2 parts planned · 2 PRs already wait for your review', action: { label: 'Build 2 parts', do: 'build' } })
    expect(found.rows.map((row) => row.detail)).toEqual(['waits for no other part', 'after Part 1'])
    expect(openRows(found)).toEqual({ plan: 2 })
  })

  test('while it builds, a slice with a PR moves to Review', () => {
    const launch = { mode: 'herdr' as const, parallel: 9, started: ['S1'], at: ago(1) }
    const found = item({ work: [work({ slices, launch, guided: true })], projects: [project([pr(1, { title: 'S1 Model [AB-1]' })])] })
    expect(openRows(found)).toEqual({ build: 1, review: 1 })
    expect(found.rows.map((row) => row.id)).toEqual([`pr:${REPO}#1`, 'slice:w-aaaaaaaa:S2'])
    expect(found.next.text).toBe('Next: you, review Part 1 #1')
  })
})

test('planning goes on by itself until something waits for you', () => {
  const understand = { summary: 'x', parts: [], edgeCases: [], unclear: [] }
  const audits = [{ name: 'a', status: 'pass' as const, note: '' }]
  expect(nextStepOf(work({}))).toBe('understand')
  expect(nextStepOf(work({ understand }))).toBe('specify')
  expect(nextStepOf(work({ understand, specDir: 's', questions: [question] }))).toBeNull()
  expect(nextStepOf(work({ understand, specDir: 's', questions: [question], answers: [{ id: 'q1', choice: '1', own: null, at: '', sentAt: ago(1) }] }))).toBe('plan')
  expect(nextStepOf(work({ specDir: 's', audits }))).toBe('split')
  expect(nextStepOf(work({ specDir: 's', audits, slices }))).toBeNull()
})

test('a slice starts by itself once its parent is pushed, and again when a machine has room', () => {
  const launch = { mode: 'herdr' as const, parallel: 2, started: ['S1'], at: ago(1) }
  const built = { S1: { state: 'done' as const, pr: 1, note: '' } }
  const session = { name: 'ab-1-s1', machine: 'vm', branch: 'b', at: ago(1), error: 'no machine has room for another Claude right now' }
  const open = { name: 'ab-1-s1', machine: 'vm', branch: 'b', at: ago(1) }
  const old = { ...session, error: 'no machine has herdr running and room for a new session' }
  expect(startableSlices(work({ slices, launch, guided: true, sessions: [old] }))).toEqual(['S1'])
  expect(startableSlices(work({ slices, launch, guided: true, sessions: [open] }))).toEqual([])
  expect(startableSlices(work({ slices, launch, guided: true }))).toEqual(['S1'])
  expect(startableSlices(work({ slices, launch, guided: true, buildMarks: built }))).toEqual(['S2'])
  expect(startableSlices(work({ slices, launch, buildMarks: built }))).toEqual([])
  expect(startableSlices(work({ slices, launch, guided: true, sessions: [session] }))).toEqual(['S1'])
  expect(startableSlices(work({ slices, launch, guided: true, sessions: [{ ...session, error: 'herdr is not installed' }] }))).toEqual([])
})

test('a build that may not go on says why', () => {
  const launch = { mode: 'herdr' as const, parallel: 2, started: ['S1'], at: ago(1) }
  const over = { work: [work({ slices, launch, guided: true, buildMarks: { S1: { state: 'done' as const, pr: 1, note: '' } } })], projects: [project([pr(1, { title: 'S1 Model [AB-1]', status: 'waiting' })])] }
  expect(item(over).next).toMatchObject({ who: 'app', sub: expect.stringContaining('1 ready to start') })
  expect(item({ ...over, halted: 'paused' }).next).toMatchObject({ who: 'you', sub: 'Autopilot is paused, so no new part starts' })
})

test('a build from before the app went on by itself waits for your click, and says so', () => {
  const launch = { mode: 'herdr' as const, parallel: 2, started: ['S1'], at: ago(1) }
  const found = item({ work: [work({ slices, launch, buildMarks: { S1: { state: 'done' as const, pr: 1, note: '' } } })], projects: [project([pr(1, { title: 'S1 Model [AB-1]', status: 'waiting' })])] })
  expect(found.next).toMatchObject({ who: 'you', text: 'Next: you, build Part 2', action: { label: 'Build', do: 'build', data: { slice: 'S2' } } })
  expect(found.rows.at(-1)?.detail).not.toContain('in a few minutes')
})

describe('an idea and a task', () => {
  test('an idea stops at Decide until it has a ticket', () => {
    const idea = { kind: 'idea' as const, ticket: null }
    expect(item({ work: [work(idea)] }, 'work:w-aaaaaaaa')).toMatchObject({ kind: 'idea', stage: 'understand', next: { action: { do: 'cards' } } })
    expect(item({ work: [work({ ...idea, ideaDecisions: { questions: [question], answers: [] } })] }, 'work:w-aaaaaaaa')).toMatchObject({ stage: 'decide', next: { action: { do: 'answer' } } })
  })

  test('once the answers are worked in, the next step is the ticket', () => {
    const messages = [{ role: 'claude' as const, text: 'Worked in', at: ago(1), step: 'idea-decide' as const }]
    expect(item({ work: [work({ kind: 'idea', ticket: null, messages })] }, 'work:w-aaaaaaaa')).toMatchObject({ stage: 'decide', next: { action: { do: 'draft-ticket' } } })
  })

  test('a task waits for the plan, then for the step that asks, then for the review', () => {
    const plan = [{ id: 's1', title: 'Count', detail: '', asksFirst: false }, { id: 's2', title: 'Run', detail: '', asksFirst: true }]
    const base = { plan, found: {}, questions: [], approvedAt: null, reached: {}, report: null }
    const task = (over: object) => item({ work: [work({ kind: 'task', ticket: null, task: { ...base, ...over } })] }, 'work:w-aaaaaaaa')
    expect(task({})).toMatchObject({ stage: 'decide', next: { text: 'Next: you, approve the plan', sub: '2 steps · 1 asks you first' } })
    const report = { status: 'waiting', summary: '', waitingFor: 'a login', tested: '', logs: '', prUrl: null, ticket: null }
    expect(task({ approvedAt: ago(1), reached: { s1: '' }, report })).toMatchObject({ stage: 'build', next: { text: 'Next: you, step 2 needs your yes' } })
    // A question with options is a choice, not a yes; and a step after the last one done is never "step 1".
    const options = [{ key: '1', label: 'Split it', detail: '' }]
    expect(task({ approvedAt: ago(1), reached: { s2: '' }, report: { ...report, waitingFor: 'What next?', options } })).toMatchObject({ next: { text: 'Next: you, choose how to go on', sub: 'What next?', action: { label: 'Choose', do: 'choose' } } })
    // The Next line says what the choice is about: the first sentence of what happened, not only the question.
    const told = { ...report, summary: 'All nine draft PRs are open. Two of them conflict.', waitingFor: 'What should I do next?', options }
    expect(task({ approvedAt: ago(1), reached: { s2: '' }, report: told }).next).toMatchObject({ sub: 'All nine draft PRs are open.', action: { do: 'choose' } })
    expect(task({ approvedAt: ago(1), reached: { s1: '' }, report: { ...report, runAsYou: undefined, options: [{ key: '1', label: 'Keep both', detail: '' }] } }).next.action).toMatchObject({ label: 'Choose' })
    expect(task({ approvedAt: ago(1), report: { ...report, status: 'done', prUrl: `https://github.com/${REPO}/pull/12` } })).toMatchObject({ stage: 'review', next: { text: 'Next: you, review #12' } })
  })

  test('a task started from the chat does not ask for its old plan again', () => {
    const task = { plan: [{ id: 's1', title: 'Count', detail: '', asksFirst: true }], found: {}, questions: ['Which?'], approvedAt: null, reached: {}, report: null }
    const sessions = [{ name: 'ab-1-h1', machine: 'homebox', branch: 'me/ab-1-h1', at: ago(2) }]
    const alone = item({ work: [work({ kind: 'task', ticket: null, task, sessions })] }, 'work:w-aaaaaaaa')
    expect(alone).toMatchObject({ stage: 'build', next: { who: 'app', sub: '1 Claude session started from the chat' } })
    const withPrs = item({ work: [work({ kind: 'task', ticket: 'AB-1', task, sessions })], projects: [project([pr(1)])] }, 'feature:AB-1')
    expect(withPrs.next.text).not.toContain('approve the plan')
    expect(withPrs.next.text).toContain('review')
    // The plan was brought up to date in the chat: the same, also with the time it started saved.
    expect(item({ work: [work({ kind: 'task', ticket: null, task: { ...task, approvedAt: ago(2) }, sessions })] }, 'work:w-aaaaaaaa').next.text).not.toContain('go on')
  })

  test('a task whose PR is merged or closed asks you to close it, also when the PR is in no project', () => {
    const report = { status: 'done', summary: 'Cleaned up', waitingFor: '', tested: '', logs: '', prUrl: `https://github.com/${REPO}/pull/12`, ticket: null }
    const task = { plan: [], found: {}, questions: [], approvedAt: ago(1), reached: {}, report } as never
    const next = (prStates: World['prStates']) => item({ work: [work({ kind: 'task', ticket: null, task })], prStates }, 'work:w-aaaaaaaa').next
    expect(next({ [`${REPO}#12`]: 'open' }).text).toBe('Next: you, review #12')
    expect(next({ [`${REPO}#12`]: 'merged' })).toMatchObject({ text: 'Next: you, close it', sub: '#12 is merged' })
    expect(next({ [`${REPO}#12`]: 'closed' })).toMatchObject({ text: 'Next: you, close it', sub: '#12 was closed without merging' })
  })

  test('a task made a project is the project: its old address opens it, its choice and title stay', () => {
    const options = [{ key: '1', label: 'Hold', detail: '' }]
    const report = { status: 'waiting', summary: 'I split the webhook PR in two.', waitingFor: 'Shall I start the four held tickets?', tested: '', logs: '', prUrl: null, ticket: null, options }
    const task = { plan: [{ id: 's1', title: 'Find', detail: '', asksFirst: false }], found: {}, questions: [], approvedAt: ago(9), reached: { s1: '' }, report } as never
    const promoted = work({ kind: 'task', ticket: 'AB-1', title: 'AB-1 Turn the canvas bugs into tickets', task })
    const unnamed = { ...project([pr(1)]), title: 'AB-1', tickets: [] }
    const found = item({ work: [promoted], projects: [unnamed] }, 'work:w-aaaaaaaa')
    expect(found).toMatchObject({ id: 'feature:AB-1', kind: 'feature', workId: 'w-aaaaaaaa', title: 'Turn the canvas bugs into tickets', next: { action: { do: 'choose' } } })
  })

  test('GitHub is asked only about PRs that no project knows', () => {
    const report = (number: number) => ({ task: { report: { prUrl: `https://github.com/${REPO}/pull/${number}` } } }) as never
    const found = outsidePrs({ projects: [project([pr(1)])], improvements: {}, jobs: [], work: [work(report(1)), work(report(12)), work(report(12)), { ...work(report(13)), archived: true }] })
    expect(found).toEqual([{ repo: REPO, number: 12 }])
  })
})

describe('a pull request that GitHub was not read for yet', () => {
  const opened = (prUrl: unknown) => ({ result: { prUrl } })
  test('is one that no project lists', () => {
    expect(opensUnknownPr(opened(`https://github.com/${REPO}/pull/8`), [project([pr(7)])])).toBe(true)
    expect(opensUnknownPr(opened(`https://github.com/${REPO}/pull/7`), [project([pr(7)])])).toBe(false)
    expect(opensUnknownPr(opened(null), [project([])])).toBe(false)
    expect(opensUnknownPr({ result: null }, [])).toBe(false)
  })
  test('knows when the projects still say that a review is being prepared', () => {
    const read = [project([pr(7, { status: 'ordering' }), pr(8, { status: 'ready' })])]
    expect(saysPreparing(read, { repo: REPO.toUpperCase(), number: 7 })).toBe(true)
    expect(saysPreparing(read, { repo: REPO, number: 8 })).toBe(false)
    expect(saysPreparing(read, { repo: 'other/repo', number: 7 })).toBe(false)
  })
})

describe('a bug', () => {
  const bug = ticket('AB-9', { bug: true, state: 'Todo', stateType: 'unstarted' })
  const withBug = (over: Partial<World>, prs: HubPr[] = []) => item({ projects: [project([pr(1, { status: 'waiting' }), ...prs], [{ ...bug, prs: prs.map((entry) => entry.number) }])], automation: { 'AB-1': facts() }, ...over }, 'bug:AB-9')
  const found = (result: object) => job({ result: { summary: 'rounds', ...result } })

  test('says once that Claude prepares the review of the fix', () => {
    expect(withBug({}, [pr(9, { status: 'ordering' })]).next).toMatchObject({ who: 'app', text: 'Next by itself: prepare the review of #9', sub: '' })
  })
  test('a bug that waits for an answer is quiet, unless something stopped', () => {
    const wait = { ticket: 'AB-9', reason: 'Omer says which screen', thread: null, since: ago(1), until: new Date(NOW + 7 * 24 * HOUR).toISOString(), state: 'waiting' as const, checkedAt: null, reply: null, ping: null, pingSentAt: null }
    expect(withBug({ jobs: [found({ area: 'frontend', sure: true })], waits: [wait] }).next).toMatchObject({ who: 'others', text: 'Waiting: Omer says which screen' })
    const stopped = job({ id: 'j3', kind: 'fix', state: 'failed', createdAt: ago(1), startedAt: ago(1), finishedAt: ago(0.5), answer: 'Claude on vm exited with code 1 before finishing: tests failed' })
    expect(withBug({ jobs: [found({ area: 'frontend', sure: true }), stopped], waits: [wait] }).next).toMatchObject({ tone: 'stopped', action: { label: 'Try again' } })
  })

  test('a fix run that opened no pull request says so, instead of offering the same fix again', () => {
    const fix = job({ id: 'j2', kind: 'fix', createdAt: ago(1), startedAt: ago(1), finishedAt: ago(0.5), result: { prUrl: null, summary: 'The rounding is in a vendored library' } })
    expect(withBug({ jobs: [found({ area: 'backend', sure: true }), fix] }).next).toMatchObject({ who: 'you', tone: 'stopped', text: 'Next: you, read what Claude did: it opened no pull request', action: { label: 'Read', do: 'watch', data: { job: 'j2' } }, more: [{ label: 'Try again', do: 'retry', data: { job: 'j2' } }] })
    expect(withBug({ jobs: [found({ area: 'backend', sure: true }), { ...fix, seen: true }] }).next.text).toBe('Next: you, open a draft fix PR?')
    expect(withBug({ jobs: [found({ area: 'backend', sure: true }), { ...fix, result: { prUrl: 'https://github.com/acme/app/pull/8' } }] }, [pr(8, { bug: true, tickets: ['AB-9'] })]).next.text).toContain('#8')
  })

  test('a pull request that Claude just opened can be reviewed before GitHub is read again', () => {
    const fix = job({ id: 'j2', kind: 'fix', createdAt: ago(1), startedAt: ago(1), finishedAt: ago(0.5), result: { prUrl: 'https://github.com/acme/other/pull/8', summary: 'rounds by the currency' } })
    const bug = withBug({ jobs: [found({ area: 'backend', sure: true }), fix] })
    expect(bug.next).toMatchObject({ who: 'you', text: 'Next: you, review #8', action: { label: 'Start review', do: 'open', href: '?pr=acme%2Fother%238' } })
    expect(bug.prs).toMatchObject([{ number: 8, state: 'open', href: '?pr=acme%2Fother%238' }])
  })

  test('a fix run without a pull request says nothing about a bug that has one to act on', () => {
    const fix = job({ id: 'j2', kind: 'fix', createdAt: ago(9), startedAt: ago(9), finishedAt: ago(8), result: { prUrl: null, summary: 'Nothing to change here' } })
    const jobs = [found({ area: 'backend', sure: true }), fix]
    expect(withBug({ jobs }, [pr(90, { tickets: ['AB-9'], bug: true, status: 'ready' })]).next.text).toBe('Next: you, review #90')
    expect(withBug({ jobs }, [merged(90, 5, { tickets: ['AB-9'], bug: true })]).next.text).not.toContain('read the fix run')
    expect(withBug({ jobs }, [merged(90, 10, { tickets: ['AB-9'], bug: true })]).next.text).toContain('Next: you, read what Claude did: it opened no pull request')
    const byTeam = project([], [bug])
    expect(item({ projects: [{ ...byTeam, teamPrs: [pr(91, { tickets: ['AB-9'] })] }], automation: { 'AB-1': facts() }, jobs }, 'bug:AB-9').next.text).not.toContain('read the fix run')
  })

  test('sure and backend skips Decide, sure and frontend asks who takes it, not sure guesses nothing', () => {
    expect(withBug({ jobs: [found({ area: 'backend', sure: true })] })).toMatchObject({ kind: 'bug', stage: 'build', project: 'AB-1', next: { text: 'Next: you, open a draft fix PR?', action: { do: 'fix' } } })
    expect(withBug({ jobs: [found({ area: 'frontend', sure: true })] })).toMatchObject({ stage: 'decide', next: { sub: 'Frontend · Dana Front can take it', action: { do: 'hand-over' } } })
    expect(withBug({ jobs: [found({ area: 'unclear', sure: false })] }).next).toMatchObject({ text: 'Next: you, pick a way forward · Claude is not sure', action: { do: 'look-into' } })
  })

  test('the Next line of a bug with a PR says what holds the PR, not that it is ready or how many lines it has', () => {
    const fix = (over: Partial<HubPr>) => withBug({}, [pr(90, { tickets: ['AB-9'], bug: true, status: 'ready', ...over })]).next
    expect(fix({})).toMatchObject({ text: 'Next: you, review #90', sub: '' })
    expect(fix({ behindParent: true }).sub).toBe('needs an update')
    expect(fix({ status: 'review', detail: '2 of 5 steps reviewed' }).sub).toBe('2 of 5 steps reviewed')
  })

  test('its PR decides Review and Ship, and stays out of the stack of the feature', () => {
    const fix = pr(90, { title: 'Round [AB-9]', tickets: ['AB-9'], bug: true, status: 'ready' })
    expect(withBug({}, [fix])).toMatchObject({ stage: 'review', next: { text: 'Next: you, review #90' } })
    const feature = item({ projects: [project([pr(1), fix], [{ ...bug, prs: [90] }])], automation: { 'AB-1': facts() } })
    expect(feature.rows.map((row) => row.number)).toEqual([1])
    expect(feature.children).toMatchObject([{ id: 'bug:AB-9', stage: 'review' }])
  })

  test('a check that waits for the rollout can be started now', () => {
    const fix = merged(90, 5, { title: 'Round [AB-9]', tickets: ['AB-9'], bug: true })
    const waits = withBug({ rollouts: [{ id: `${REPO}#90`, ticket: 'AB-1', repo: REPO, number: 90, title: '', mergeSha: 'abc', mergedAt: ago(1), state: 'waiting', note: 'demo rolls out', checks: 1, lastCheckAt: ago(1), nextCheckAt: null }] as unknown as World['rollouts'], jobs: [found({ area: 'backend', sure: true })] }, [fix])
    expect(waits.next).toMatchObject({ who: 'app', action: { label: 'Check now', do: 'check', data: { pr: '90' } } })
  })

  test('a failed check on demo asks: fix again or revert', () => {
    const fix = merged(90, 5, { title: 'Round [AB-9]', tickets: ['AB-9'], bug: true })
    const failed = withBug({ jobs: [found({ area: 'backend', sure: true }), job({ id: 'j2', kind: 'verify', subject: '#90', input: { bugs: 'AB-9', pr: '90' }, result: { fixed: false } })] }, [fix])
    expect(failed).toMatchObject({ stage: 'verify', next: { text: 'Next: you, fix again (try 2 of 3) or revert #90', tone: 'stopped', action: { do: 'fix-again' }, more: [{ label: 'Revert #90' }] } })
  })

  test('a check on demo that passed leaves only the close, and says when the ticket came back since', () => {
    const fix = merged(90, 5, { title: 'Round [AB-9]', tickets: ['AB-9'], bug: true })
    const check = (result: object) => job({ id: 'j2', kind: 'verify', subject: '#90', input: { bugs: 'AB-9', pr: '90' }, result: { fixed: true, rolledOut: true, ...result } })
    const passed = withBug({ jobs: [found({ area: 'backend', sure: true }), check({})] }, [fix])
    expect(passed).toMatchObject({ stage: 'close', next: { text: 'Next: you, close it: move AB-9 to Done', sub: 'Check on demo passed', action: { label: 'Close…', do: 'close' } } })
    const toQa = withBug({ jobs: [found({ area: 'backend', sure: true }), check({ canMove: [{ ticket: 'AB-9', to: 'Ready for QA' }] })] }, [fix])
    expect(toQa.next.text).toBe('Next: you, close it: move AB-9 to Ready for QA')
    const reopened = withBug({ jobs: [found({ area: 'backend', sure: true }), check({ moved: ['AB-9 -> Ready for QA'] })] }, [fix])
    expect(reopened).toMatchObject({ stage: 'close', next: { sub: 'Check on demo passed · it moved AB-9 to Ready for QA, and AB-9 is Todo again since' } })
  })

  test('a chat about the bug after the check passed keeps Close; a real run still moves it', () => {
    const fix = merged(90, 5, { title: 'Round [AB-9]', tickets: ['AB-9'], bug: true })
    const check = job({ id: 'j2', kind: 'verify', subject: '#90', input: { bugs: 'AB-9', pr: '90' }, result: { fixed: true, rolledOut: true } })
    const chat = job({ id: 'j3', kind: 'chat', subject: 'AB-9', input: { bug: 'AB-9', message: 'what happens now?' }, state: 'running', finishedAt: null })
    const asked = withBug({ jobs: [found({ area: 'backend', sure: true }), check, chat] }, [fix])
    expect(asked).toMatchObject({ stage: 'close', next: { who: 'you', text: 'Next: you, close it: move AB-9 to Done', sub: 'Check on demo passed · Claude is answering your question' } })
    const checking = job({ id: 'j4', kind: 'verify', subject: '#90', input: { bugs: 'AB-9', pr: '90' }, state: 'running', finishedAt: null, result: null })
    expect(withBug({ jobs: [found({ area: 'backend', sure: true }), check, checking] }, [fix])).toMatchObject({ stage: 'verify', next: { who: 'app', text: 'Next by itself: check on demo' } })
  })

  test("an open question of the lead about the bug outranks the close, and stands on the bug's and the project's page", () => {
    const fix = merged(90, 5, { title: 'Round [AB-9]', tickets: ['AB-9'], bug: true })
    const check = job({ id: 'j2', kind: 'verify', subject: '#90', input: { bugs: 'AB-9', pr: '90' }, result: { fixed: true, rolledOut: true } })
    const question = { id: 'q:ab-1:ab-9', project: 'AB-1', ticket: 'AB-9', askedBy: 'lead' as const, text: 'Round half up (A) or down (B)?', options: [{ key: 'A', text: 'half up' }, { key: 'B', text: 'down' }], recommended: 'A', askedAt: ago(144), lastAskedAt: ago(140), times: 2, found: 'chat' as const, state: 'open' as const }
    const asked = withBug({ jobs: [found({ area: 'backend', sure: true }), check], questions: [question] }, [fix])
    expect(asked.next).toMatchObject({ who: 'you', tone: 'you', text: "Next: you, answer Claude’s question", sub: 'Round half up (A) or down (B)?', action: { label: 'Answer', do: 'question' } })
    expect(asked.questions).toEqual([question])
    // The page answers Next's question from the same item, so Answer always has a card to open.
    expect(askedByNext(asked.next, asked.questions)).toEqual(question)
    expect(questionCards(asked.questions, { list: false, asks: askedByNext(asked.next, asked.questions) !== null, open: true })).toEqual([question])
    const feature = item({ projects: [project([pr(1), fix], [{ ...bug, prs: [90] }])], automation: { 'AB-1': facts() }, questions: [question] })
    expect(feature.questions).toEqual([question])
    expect(feature.children.find((child) => child.id === 'bug:AB-9')?.next).toBe("Next: you, answer Claude’s question")
    expect(feature.next.text).not.toBe("Next: you, answer Claude’s question")
    const answered = withBug({ jobs: [found({ area: 'backend', sure: true }), check], questions: [{ ...question, state: 'answered' }] }, [fix])
    expect(answered.next.text).toBe('Next: you, close it: move AB-9 to Done')
    expect(answered.questions).toEqual([])
  })

  test('an old address finds it', () => {
    const items = readItems(world({ projects: [project([], [bug])], automation: { 'AB-1': facts() } }))
    expect(items.detail('feature:AB-9')?.id).toBe('bug:AB-9')
    expect(items.detail('feature:NO-1')).toBeNull()
  })
})

test('a sub-ticket opens the page of its project', () => {
  const items = readItems(world({ projects: [project([], [ticket('AB-2')])] }))
  expect(items.detail('feature:AB-2')?.id).toBe('feature:AB-1')
})

test('an alert is an item before it has a ticket', () => {
  const link = 'https://x.slack.com/archives/C2/p1700000000000300'
  const alert = { channel: '#production', link, at: ago(1), title: 'Save crashes', source: 'sentry' as const, handled: false }
  expect(item({ alerts: [alert] }, 'bug:alert:C2:1700000000.000300')).toMatchObject({ kind: 'bug', title: 'Save crashes', source: 'from Slack #production', stage: 'understand', next: { action: { label: 'Look into it' } } })
})

test('an alert not looked into yet opens the alert in Slack', () => {
  const link = 'https://x.slack.com/archives/C2/p1700000000000300'
  const alert = { channel: '#production', link, at: ago(1), title: 'Save crashes', source: 'sentry' as const, handled: false }
  expect(item({ alerts: [alert] }, 'bug:alert:C2:1700000000.000300').next.more).toContainEqual({ label: 'Open the alert', do: 'open', href: link })
})

describe('an alert Claude could not find', () => {
  const unknown = { summary: 'Not investigated: no alert link was given.', confidence: 'unsure' as const, timeline: [], cause: 'Unknown: not investigated yet.', checked: 'Nothing yet', next: 'nothing' as const, reply: '', slug: 'no-alert-link' }
  const alertWork = (over: Partial<WorkFacts>) => work({ kind: 'alert', ticket: null, title: 'Alert a team member found', alert: unknown, step: { name: 'investigate', status: 'done', startedAt: ago(3), finishedAt: ago(2), error: null } as never, ...over })
  test('without a link it asks for the link first, and offers no fix for an unknown cause', () => {
    const found = item({ work: [alertWork({})] }, 'work:w-aaaaaaaa')
    expect(found.next).toMatchObject({ who: 'you', text: 'Next: you, add the link to the alert', sub: 'Claude could not find the alert without it', action: { label: 'Add the link', do: 'context' } })
    expect(findingOfAlert(alertWork({}))?.causes).toBeUndefined()
  })
  test('a bug told in words, where Claude has a guess, is the usual choice', () => {
    const guessed = alertWork({ notes: 'Save crashes on the payout page', alert: { ...unknown, cause: 'The form sends an empty bank id' } })
    expect(item({ work: [guessed] }, 'work:w-aaaaaaaa').next).toMatchObject({ text: 'Next: you, pick a way forward · Claude is not sure' })
  })
  test('with a link it is the usual choice, still without a cause that is unknown', () => {
    const linked = alertWork({ links: [{ url: 'https://x.slack.com/archives/C2/p1', kind: 'slack' } as never] })
    expect(item({ work: [linked] }, 'work:w-aaaaaaaa').next).toMatchObject({ text: 'Next: you, pick a way forward · Claude is not sure', action: { do: 'look-into' } })
    expect(findingOfAlert(linked)?.causes).toBeUndefined()
    expect(findingOfAlert({ ...linked, alert: { ...unknown, cause: 'The cache keeps the old role' } })?.causes).toEqual([{ cause: 'The cache keeps the old role', evidence: '' }])
  })
})

test('a bug named after its ticket does not say the id twice', () => {
  const named = work({ kind: 'alert', ticket: 'AB-9', title: 'AB-9 Invoices do not sync', alert: null })
  expect(item({ work: [named] }, 'work:w-aaaaaaaa').title).toBe('Invoices do not sync')
  expect(item({ work: [{ ...named, title: 'AB-9' }] }, 'work:w-aaaaaaaa').title).toBe('AB-9')
})

test('a cause Claude does not know is not one to fix', () => {
  const result = { area: 'backend', sure: false, summary: 'Not clear.', causes: [{ cause: 'Unknown: the logs are gone', evidence: '' }, { cause: 'The retry job skipped it', evidence: 'no run for it' }] }
  expect(findingOfJob(job({ result }))?.causes).toEqual([{ cause: 'The retry job skipped it', evidence: 'no run for it' }])
})

test('an alert nobody looked into yet says when it was posted', () => {
  const link = 'https://x.slack.com/archives/C2/p1700000000000300'
  const alert = { channel: '#production', link, at: ago(5), title: 'Save crashes', source: 'sentry' as const, handled: false }
  expect(item({ alerts: [alert] }, 'bug:alert:C2:1700000000.000300')).toMatchObject({ updatedAt: ago(5) })
})

describe('an alert Claude is sure about', () => {
  const found = (next: 'fix' | 'ticket' | 'idea' | 'nothing', over: Partial<WorkFacts> = {}) =>
    item({ work: [work({ kind: 'alert', ticket: null, alert: { summary: 'A seller cannot open the PDF', timeline: [], cause: 'old rows', confidence: 'sure', checked: '', notChecked: '', next, reply: '', slug: '', why: 'The repair never ran' }, ...over })] }, 'work:w-aaaaaaaa')
  const buttons = (next: Parameters<typeof found>[0]) => [found(next).next.action, ...found(next).next.more].map((action) => action?.do)

  test('its own pick comes first, and every other way stays on the page', () => {
    expect(buttons('fix')).toEqual(['fix', 'draft-ticket', 'hand-over', 'not-a-bug'])
    expect(buttons('ticket')).toEqual(['draft-ticket', 'fix', 'hand-over', 'not-a-bug'])
    expect(buttons('idea')).toEqual(['to-idea', 'fix', 'draft-ticket', 'hand-over', 'not-a-bug'])
    expect(buttons('nothing')[0]).toBe('not-a-bug')
  })

  test('a ticket for somebody else is not called a frontend bug', () => {
    expect(found('ticket').next.sub).not.toContain('Frontend')
    expect(found('ticket').next.sub).toContain('Claude suggests a ticket')
  })

  test('a drafted ticket waits for you until it is in Linear', () => {
    expect(found('ticket', { ticketDraft: { title: 'Repair the rows', description: 'x' } }).next.action?.do).toBe('review-draft')
  })
})

describe('the page of a bug', () => {
  const bug = { id: 'AB-9', title: 'Pay now is missing', state: 'In Progress', stateType: 'started', url: '', assignee: 'Matan', creator: 'guy@acme.com', createdAt: ago(90), parent: 'AB-1', prs: [8], labels: ['Bug'], creatorId: null }
  const team = { repo: REPO, number: 9, title: 'the other half', url: 'https://github.com/acme/app/pull/9', author: 'meital', state: 'merged' as const, tickets: ['AB-9'] }
  const found = item({ projects: [{ ...project([pr(7, { tickets: ['AB-9'] }), pr(8, { tickets: ['AB-9'], state: 'closed', status: 'closed' }), pr(6)], [ticket('AB-9', { bug: true, prs: [8], assignee: 'Matan', creator: 'guy@acme.com' })]), teamPrs: [team] }], automation: { 'AB-1': facts({ bugs: [bug] }) } }, 'bug:AB-9')

  test('it lists every pull request of the bug, also a teammate’s, open ones first', () => {
    expect(found.prs.map((entry) => [entry.number, entry.state, entry.author])).toEqual([
      [7, 'open', null],
      [8, 'closed', null],
      [9, 'merged', 'meital'],
    ])
  })

  test('a pull request Claude just opened is there before GitHub was read again', () => {
    const fix = job({ kind: 'fix', subject: 'AB-9', result: { prUrl: 'https://github.com/acme/app/pull/12' } })
    const now = item({ projects: [project([pr(6)], [ticket('AB-9', { bug: true })])], automation: { 'AB-1': facts({ bugs: [bug] }) }, jobs: [fix] }, 'bug:AB-9')
    expect(now.prs.map((entry) => [entry.number, entry.state])).toEqual([[12, 'open']])
  })

  test('it says who reported it and who has it', () => {
    expect(found.people).toEqual({ assignee: 'Matan', creator: 'guy@acme.com' })
  })
})

describe('a machine that does not answer', () => {
  const down = { down: [{ id: 'homebox', name: 'homebox' }], places: { features: { 'AB-1': 'homebox' }, usual: 'dev-vm' } }
  test('the next move is yours: wait, or move the work', () => {
    const { next } = item({ projects: [project(seven)], ...down })
    expect(next).toMatchObject({ who: 'you', tone: 'stopped', text: 'Next: you, wait or move it · homebox does not answer', sub: 'Then you, answer Claude on Part 3 #3 · blocks 4', action: { label: 'Move to another machine…', do: 'open', href: '?item=feature%3AAB-1&move=item%3Afeature%3AAB-1' } })
    expect(next.more[0]).toMatchObject({ label: 'Answer' })
  })
  test('work on another machine is not touched by it', () => {
    expect(item({ projects: [project(seven)], ...down, places: { features: {}, usual: 'dev-vm' } }).next.text).toContain('answer Claude')
  })
})

test('an update of the stack that stopped on a conflict comes first', () => {
  const found = item({ projects: [project(seven)], updatesStopped: { 'pr:acme/app#4': 'Conflict in a.go' } })
  expect(found.rows.find((row) => row.number === 4)).toMatchObject({ statusText: 'Update stopped', tone: 'stopped', detail: 'Conflict in a.go', filter: 'you' })
  expect(found.next.sub).toContain('more for you')
})

test('a closed feature that a later bug points at is back in Verify', () => {
  const done = { ...project([merged(1, 100)]), tickets: [ticket('AB-1', { state: 'Done', stateType: 'completed' })] }
  const bug = { id: 'XY-9', title: 'Wrong total', state: 'Todo', stateType: 'unstarted', url: '', assignee: null, creator: null, createdAt: null, parent: null, prs: [] }
  expect(item({ projects: [done] }).group).toBe('finished')
  const found = item({ projects: [{ ...done, reopened: true }], automation: { 'AB-1': facts({ bugs: [bug] }) }, reopened: { 'AB-1': { by: 'XY-9', isBug: true, text: 'XY-9 points at #1', at: ago(1) } } })
  expect(found).toMatchObject({ stage: 'verify', group: 'active', next: { text: 'Next: you, look at XY-9, which reopened this', tone: 'stopped', action: { href: '?item=bug%3AXY-9' } } })
  expect(found.children.map((child) => child.ticket)).toEqual(['XY-9'])
})

test('a bug whose cause is not clear stops in Decide with the causes, the evidence and the next check', () => {
  const result = { area: 'backend', sure: false, summary: 'The payout stays pending.', causes: [{ cause: 'The webhook arrived late', evidence: 'the log of 09:12' }, { cause: 'The retry job skipped it', evidence: 'no run for it' }, { evidence: 'nothing' }], next: 'read the retry job runs of the last 7 days' }
  expect(findingOfJob(job({ result }))).toMatchObject({ sure: false, causes: [{ cause: 'The webhook arrived late', evidence: 'the log of 09:12' }, { cause: 'The retry job skipped it', evidence: 'no run for it' }], next: 'read the retry job runs of the last 7 days' })
  expect(findingOfJob(job({ result: { ...result, sure: true } }))).not.toHaveProperty('causes')
  const bug = item({ projects: [project([], [ticket('AB-9', { bug: true, parent: 'AB-1' })])], automation: { 'AB-1': facts() }, jobs: [job({ result })] }, 'bug:AB-9')
  expect(bug).toMatchObject({ stage: 'decide', next: { text: 'Next: you, pick a way forward · Claude is not sure', sub: 'Two causes fit what Claude found; no fix is written', action: { do: 'look-into', data: { note: 'read the retry job runs of the last 7 days' } } } })
})

describe('a feature whose next move is a bug', () => {
  const bug = ticket('AB-9', { bug: true, parent: 'AB-1' })
  test('"review #8" opens the review of #8, and the bug is one click away', () => {
    const next = item({ projects: [project([pr(8, { bug: true, tickets: ['AB-9'] })], [{ ...bug, prs: [8] }])] }).next
    expect(next.text).toContain('review #8')
    expect(next.action).toEqual({ label: 'Start review', do: 'open', href: '?pr=acme%2Fapp%238' })
    expect(next.more).toEqual([{ label: 'Open the bug', do: 'open', href: '?item=bug%3AAB-9' }])
  })
  test('what only the page of the bug can do opens that page', () => {
    expect(item({ projects: [project([], [bug])] }).next.action?.label).toBe('Open the bug')
  })
  test('a long answer of a run is one sentence in the line', () => {
    const report = { status: 'done' as const, summary: 'It is done. And then a lot more was said.', prUrl: null }
    const found = item({ work: [work({ kind: 'task', ticket: null, task: { plan: [], found: {}, questions: [], approvedAt: ago(3), reached: {}, report } as never })] }, 'work:w-aaaaaaaa')
    expect(found.next.sub).toBe('It is done.')
  })
})

test('an item that waits for a person also says that its machine does not answer, and can be moved', () => {
  const down = { down: [{ id: 'homebox', name: 'homebox' }], places: { features: { 'AB-1': 'homebox' }, usual: 'dev-vm' } }
  const wait = { ticket: 'AB-1', reason: 'OK from support', thread: null, since: ago(5), until: ago(-48), state: 'waiting', reply: null }
  const next = item({ projects: [project([merged(1, 90)])], waits: [wait as never], ...down }).next
  expect(next).toMatchObject({ who: 'others', text: 'Waiting: OK from support' })
  expect(next.sub).toMatch(/^homebox does not answer · /)
  expect(next.more.at(-1)).toMatchObject({ label: 'Move to another machine…' })
})

describe('wholeFeatureDone', () => {
  const done = (prs: HubPr[], over: { item?: WorkFacts } = {}) => wholeFeatureDone(project(prs), over.item ? [over.item] : [])

  test('every PR of the stack merged and nothing left of the plan', () => {
    expect(done([merged(1, 5), merged(2, 4, { parent: 1 })], { item: work({ slices }) })).toEqual({ at: ago(4), prs: 2 })
  })

  test('an open PR, a planned slice without a PR, or no PR at all is not done', () => {
    expect(done([merged(1, 5), pr(2, { parent: 1 })])).toBeNull()
    expect(done([merged(1, 5)], { item: work({ slices }) })).toBeNull()
    expect(done([])).toBeNull()
  })

  test('a closed PR does not count, and a finished feature is not checked any more', () => {
    expect(done([merged(1, 5), pr(2, { state: 'closed', status: 'closed' })])).toEqual({ at: ago(5), prs: 1 })
    expect(wholeFeatureDone({ ...project([merged(1, 5)]), tickets: [ticket('AB-1', { stateType: 'completed', state: 'Done' })] }, [])).toBeNull()
  })

  test('a feature whose last merge is weeks old is still checked, so one that waited in line is not missed', () => {
    expect(done([merged(1, 40 * 24)])).toEqual({ at: ago(40 * 24), prs: 1 })
  })

  test('its feature E2E suite in playwright-e2e is no part of the stack: open, it holds nothing back, and merged, it is no new merge', () => {
    const suite = (over: Partial<HubPr>) => pr(77, { repo: 'anchor-g/playwright-e2e', headRef: 'qa/ab-1-x', draft: true, ...over })
    expect(done([merged(1, 5), suite({})])).toEqual({ at: ago(5), prs: 1 })
    expect(done([merged(1, 5), suite({ state: 'merged', status: 'merged', mergedAt: ago(1) })])).toEqual({ at: ago(5), prs: 1 })
  })

  test('reads the plan of the newest work item of the feature', () => {
    const old = work({ id: 'w-old', createdAt: ago(80) })
    const planned = work({ id: 'w-new', slices, createdAt: ago(10) })
    expect(wholeFeatureDone(project([merged(1, 5)]), [old, planned])).toBeNull()
    expect(wholeFeatureDone(project([merged(1, 5)]), [{ ...planned, ticket: 'AB-2' }, old])).not.toBeNull()
  })
})

test('a feature you closed, put on hold, or that waits for a person is left alone by Autopilot', () => {
  const marks = (over: object = {}) => ({ archived: {}, holds: {}, ...over })
  expect(featureLeftAlone('AB-1', marks(), [])).toBe(false)
  expect(featureLeftAlone('AB-1', marks({ archived: { 'feature:AB-1': ago(1) } }), [])).toBe(true)
  expect(featureLeftAlone('AB-1', marks({ holds: { 'feature:AB-1': { why: 'x', at: ago(1) } } }), [])).toBe(true)
  expect(featureLeftAlone('AB-1', marks(), [{ ticket: 'AB-1', state: 'waiting' }])).toBe(true)
  expect(featureLeftAlone('AB-1', marks(), [{ ticket: 'AB-1', state: 'answered' }, { ticket: 'AB-2', state: 'waiting' }])).toBe(false)
  expect(featureLeftAlone('AB-1', marks({ archived: { 'feature:AB-2': ago(1) } }), [])).toBe(false)
})

describe('where new work goes', () => {
  const finding = { summary: 'This is AB-1 requirement 6', confidence: 'sure' as const, timeline: [], cause: '', checked: '', next: 'fix' as const, reply: '', slug: '' }
  const loose = work({ kind: 'alert', ticket: null, title: 'One column for many rows', alert: finding })
  const projects = [project([]), project([], [], 'AB-2')]

  test('after the first look the page asks, guessing the project the finding names', () => {
    expect(item({ projects, work: [loose] }, 'work:w-aaaaaaaa').place).toEqual({ guess: { ticket: 'AB-1', title: 'Title of AB-1' }, picks: [{ ticket: 'AB-2', title: 'Title of AB-2' }] })
    expect(item({ projects, work: [{ ...loose, alert: null }] }, 'work:w-aaaaaaaa').place).toBeNull()
  })

  test('once put under a project it is part of it and asks no more', () => {
    const placed = item({ projects, work: [{ ...loose, project: 'AB-1' }] }, 'work:w-aaaaaaaa')
    expect(placed).toMatchObject({ project: 'AB-1', place: null })
    expect(item({ projects, work: [{ ...loose, project: 'AB-1' }] }, 'feature:AB-1').children.map((child) => child.title)).toContain('One column for many rows')
    expect(item({ projects, work: [{ ...loose, alone: true }] }, 'work:w-aaaaaaaa').place).toBeNull()
  })
})

describe('a build says truthfully why a slice waits', () => {
  const at = ago(2)
  const sl = (id: string, dependsOn: string[] = []): Slice => ({ id, title: `Slice ${id}`, lane: 'go', dependsOn, tasks: 1, summary: '' })
  const SL = [sl('S1'), sl('S2', ['S1']), sl('S6', ['S1']), sl('S8', ['S1']), sl('S3', ['S2']), sl('S7', ['S3', 'S6'])]
  const open = (id: string) => ({ name: `ab-1-${id.toLowerCase()}`, machine: 'vm', branch: `b-${id}`, at })
  const s1 = pr(1, { title: 'S1 Model [AB-1]', draft: true, status: 'claude', detail: 'Claude is fixing' })
  const build = (over: Partial<WorkFacts> = {}) =>
    work({ slices: SL, guided: true, launch: { mode: 'herdr', parallel: 2, started: ['S1', 'S2', 'S6'], at }, sessions: [open('S1'), open('S2'), open('S6')], buildMarks: { S1: { state: 'done', pr: 1, note: '' } }, ...over })
  const rowOf = (found: ReturnType<typeof item>, label: string) => found.rows.find((row) => row.label === label.replace('S', 'Part '))

  test('a ready slice waits for a free slot and names the slices holding them', () => {
    const found = item({ work: [build({ launch: { mode: 'herdr', parallel: 2, started: ['S1', 'S2', 'S6'], at } })], projects: [project([s1])] })
    expect(rowOf(found, 'S8')?.detail).toBe('ready · waits: 2 of 2 at once are building (Part 2, Part 6)')
  })

  test('a slice waits for the pull requests it needs, by name', () => {
    const found = item({ work: [build()], projects: [project([s1])] })
    expect(rowOf(found, 'S3')?.detail).toBe('waits for Part 2 to open its PR')
    expect(rowOf(found, 'S7')?.detail).toBe('waits for Part 3 and Part 6 to open their PRs')
  })

  test('a slice counted as started without a session is started again by the app, not left to you', () => {
    const found = item({ work: [build({ launch: { mode: 'herdr', parallel: 3, started: ['S1', 'S2', 'S6', 'S8'], at } })], projects: [project([s1])] })
    expect(rowOf(found, 'S8')).toMatchObject({ statusText: 'Waiting', detail: 'Claude did not start on it · the app tries again when there is room' })
    expect(found.next.text).not.toContain('restart Part 8')
  })

  test("a paused Autopilot shows on the ready slices and the Next card, even while others build", () => {
    const found = item({ work: [build({ launch: { mode: 'herdr', parallel: 5, started: ['S1', 'S2', 'S6'], at } })], projects: [project([s1])], halted: 'paused' })
    expect(rowOf(found, 'S8')?.detail).toBe('ready · waits because Autopilot is paused')
    expect(found.next).toMatchObject({ who: 'you', text: expect.stringContaining('let the build go on'), sub: 'Autopilot is paused, so no new part starts' })
  })

  test('a ready slice with a free slot says it starts within minutes', () => {
    const found = item({ work: [build({ launch: { mode: 'herdr', parallel: 5, started: ['S1', 'S2', 'S6'], at } })], projects: [project([s1])] })
    expect(rowOf(found, 'S8')?.detail).toBe('ready · starts within 2 min')
  })

  test('a ready slice says when it waits for your approval of the plan', () => {
    const found = item({ work: [build({ launch: { mode: 'herdr', parallel: 5, started: ['S1', 'S2', 'S6'], at }, planReview: { openedAt: at, marks: {}, asks: {}, approval: null } })], projects: [project([s1])] })
    expect(rowOf(found, 'S8')?.detail).toBe('ready · waits until you approve the plan')
  })

  test('a built draft on a parent says what its review waits for', () => {
    const s2 = pr(2, { title: 'S2 Create [AB-1]', draft: true, parent: 1, status: 'waiting' })
    const found = item({ work: [build({ buildMarks: { S1: { state: 'done', pr: 1, note: '' }, S2: { state: 'done', pr: 2, note: '' } } })], projects: [project([s1, s2])] })
    expect(rowOf(found, 'S2')?.detail).toBe('its review waits for Part 1 #1')
  })
})

describe('a merged fix of an alert waits for demo and the dev test before Close', () => {
  const fixPr = merged(15, 1, { title: 'fix: [AB-9] retry with another card', tickets: ['AB-9'] })
  const fixWork = work({ kind: 'alert', ticket: 'AB-9', title: 'Approve and pay shows a generic error', alert: null, fix: { pr: `https://github.com/${REPO}/pull/15`, verdict: 'partial', summary: 'Opened by hand, outside the app', ticket: 'AB-9' }, fixTicket: { ticket: 'AB-9', project: 'added', assigned: false }, project: 'AB-1' } as never)
  const rollout = (over = {}) => ({ id: `${REPO}#15`, ticket: 'AB-9', repo: REPO, number: 15, title: fixPr.title, bugTickets: ['AB-9'], mergeSha: 'abc', mergedAt: ago(1), state: 'waiting' as const, note: 'demo still runs image c7b1', checks: 1, blockedChecks: 0, lastCheckAt: ago(0.5), nextCheckAt: ago(0), dismissed: false, ...over })
  const check = (over: Partial<Job> = {}) => job({ id: 'v1', ticket: 'AB-9', kind: 'verify', subject: '#15', input: { bugs: 'AB-9', pr: '15' }, ...over })
  const fixed = (over: Partial<World> = {}) => item({ projects: [project([fixPr], [], 'AB-9'), project([])], work: [fixWork], automation: { 'AB-9': facts() as never }, ...over }, 'work:w-aaaaaaaa')

  test('while the merge is on its way to demo, Verify is current and Next waits for demo', () => {
    const found = fixed({ rollouts: [rollout()] })
    expect(found.stage).toBe('verify')
    expect(found.next).toMatchObject({ who: 'app', text: 'Next by itself: wait for #15 to reach demo', sub: 'demo still runs image c7b1' })
    expect(found.next.more).toContainEqual({ label: 'Skip the test on demo', do: 'skip-check' })
  })

  test('before the app watches the merge, it still waits for demo, never Close', () => {
    const found = fixed({ rollouts: [] })
    expect(found.stage).toBe('verify')
    expect(found.next.text).toBe('Next by itself: wait for #15 to reach demo')
    const outside = item({ projects: [project([])], work: [fixWork], automation: { 'AB-9': facts() as never }, prStates: { [`${REPO}#15`]: 'merged' } }, 'work:w-aaaaaaaa')
    expect(outside.stage).toBe('verify')
  })

  test('on demo the dev test starts by itself, or you start it when Autopilot asks first', () => {
    expect(fixed({ rollouts: [rollout({ state: 'on-demo', note: '' })] }).next).toMatchObject({ who: 'app', text: 'Next by itself: test #15 on demo', action: { do: 'check', data: { pr: '15', project: 'AB-9' } } })
    const asks = fixed({ rollouts: [rollout({ state: 'on-demo', note: '' })], checkDemo: { 'AB-9': 'ask' } })
    expect(asks).toMatchObject({ stage: 'verify', next: { who: 'you', text: 'Next: you, test #15 on demo', action: { label: 'Test on demo', do: 'check' } } })
    expect(fixed({ rollouts: [rollout({ state: 'on-demo', note: '' })], jobs: [check({ state: 'running', finishedAt: null })] }).next).toMatchObject({ who: 'app', text: 'Next by itself: test #15 on demo' })
  })

  test('Close comes only after the dev test passed, or after you skipped it', () => {
    const passed = fixed({ rollouts: [rollout({ state: 'on-demo' })], jobs: [check({ result: { fixed: true, detail: 'works' } })] })
    expect(passed).toMatchObject({ stage: 'close', next: { text: 'Next: you, close it', sub: 'The test of #15 on demo passed', action: { do: 'close' } } })
    const skipped = fixed({ rollouts: [rollout()], marks: { ...EMPTY_WORLD.marks, skippedChecks: { 'work:w-aaaaaaaa': ago(0) } } })
    expect(skipped).toMatchObject({ stage: 'close', next: { text: 'Next: you, close it', sub: 'You skipped the test of #15 on demo' } })
    const failed = fixed({ rollouts: [rollout({ state: 'on-demo' })], jobs: [check({ result: { fixed: false, detail: 'still broken' } })] })
    expect(failed.stage).toBe('verify')
    expect(failed.next.text).toContain('fix again')
  })

  const asking = { kind: 'alert', ticket: 'AB-9', title: 'Approve and pay shows a generic error', alert: null, fix: { pr: `https://github.com/${REPO}/pull/15`, verdict: 'partial', summary: 'Opened by hand, outside the app', ticket: 'AB-9' }, fixTicket: { ticket: 'AB-9', project: 'added', assigned: false }, project: 'AB-1' }
  const askedWork = (status: 'running' | 'error') => work({ ...asking, running: status === 'running', step: { name: 'ask', status, startedAt: ago(0.1), finishedAt: null, error: status === 'error' ? 'boom' : null } } as never)

  test('a question to Claude after the dev test passed keeps Close, and says Claude is answering beside it', () => {
    const passed = { rollouts: [rollout({ state: 'on-demo' })], jobs: [check({ result: { fixed: true, detail: 'works' } })] }
    const asked = fixed({ ...passed, work: [askedWork('running')] })
    expect(asked).toMatchObject({ stage: 'close', next: { who: 'you', text: 'Next: you, close it', sub: 'The test of #15 on demo passed · Claude is answering your question', action: { do: 'close' } } })
    expect(fixed({ ...passed, work: [askedWork('error')] })).toMatchObject({ stage: 'close', next: { text: 'Next: you, close it', sub: 'The test of #15 on demo passed' } })
  })

  test('a question while the merge waits for demo keeps Verify', () => {
    expect(fixed({ rollouts: [rollout()], work: [askedWork('running')] })).toMatchObject({ stage: 'verify', next: { who: 'app', text: 'Next by itself: wait for #15 to reach demo' } })
  })

  test('a real run still moves the item: a fix run is Build', () => {
    const fixing = work({ ...asking, running: true, step: { name: 'fix', status: 'running', startedAt: ago(0.1), finishedAt: null, error: null } } as never)
    expect(fixed({ rollouts: [rollout({ state: 'on-demo' })], jobs: [check({ result: { fixed: true } })], work: [fixing] })).toMatchObject({ stage: 'build', next: { who: 'app', text: 'Next by itself: fix it, with a test first' } })
  })
})

describe('skipping the check of the whole feature', () => {
  const marks = (over: object = {}) => ({ archived: {}, holds: {}, handed: {}, ticks: {}, outcomes: {}, ...over })
  const both = () => [project([merged(1, 5), merged(2, 4, { parent: 1 })])]

  test('the Next card offers to skip it, next to Run…', () => {
    const found = item({ projects: both() })
    expect(found.next).toMatchObject({ text: 'Next: you, test the whole feature on demo', action: { label: 'Run…', do: 'run-menu' }, more: [{ label: 'Skip the test on demo', do: 'skip-check' }] })
    expect(found.demoCheck).toMatchObject({ on: true, chosen: null, skipped: null })
  })

  test('a skip goes to Close with Verify skipped, not passed', () => {
    const found = item({ projects: both(), marks: marks({ skippedChecks: { 'feature:AB-1': ago(1) }, skipNotes: { 'feature:AB-1': 'pure refactor' } }) })
    expect(found).toMatchObject({ stage: 'close', next: { text: 'Next: you, close it', action: { do: 'close' } } })
    expect(found.next.sub).toContain('Verify skipped: pure refactor')
    expect(found.track.find((step) => step.stage === 'verify')).toMatchObject({ state: 'skipped', note: 'Verify skipped: pure refactor' })
    expect(found.track.find((step) => step.stage === 'ship')?.state).toBe('passed')
    expect(found.rows.map((row) => [row.stage, row.checked, row.detail])).toEqual([
      ['done', false, 'merged · test on demo skipped'],
      ['done', false, 'merged · test on demo skipped'],
    ])
    expect(found.demoCheck?.skipped).toMatchObject({ by: 'you', why: 'pure refactor' })
  })

  test('a PR merged after the skip brings the check back', () => {
    const found = item({ projects: [project([merged(1, 5), merged(2, 1, { parent: 1 })])], marks: marks({ skippedChecks: { 'feature:AB-1': ago(3) } }) })
    expect(found.next.text).toBe('Next: you, test the whole feature on demo')
  })

  test('Off: Verify is skipped by itself once all PRs are merged, and Close says why', () => {
    const off = marks({ featureChecks: { 'feature:AB-1': { on: false, at: ago(40), why: 'backend refactor, no behavior change' } } })
    const found = item({ projects: both(), marks: off })
    expect(found).toMatchObject({ stage: 'close', next: { text: 'Next: you, close it' } })
    expect(found.next.sub).toContain('Verify skipped: the test on demo is Off · backend refactor, no behavior change')
    expect(found.track.find((step) => step.stage === 'verify')?.state).toBe('skipped')
    expect(found.demoCheck).toMatchObject({ on: false, skipped: { by: 'setting' } })
  })

  test('Off: a merged PR does not wait in Verify while the others are still in review', () => {
    const off = marks({ featureChecks: { 'feature:AB-1': { on: false, at: ago(40), why: '' } } })
    const found = item({ projects: [project([merged(1, 5), pr(2, { parent: 1, status: 'review' })])], marks: off })
    expect(found.stage).toBe('review')
    expect(found.rows[0]).toMatchObject({ stage: 'done', detail: 'merged · test on demo skipped' })
    expect(found.track.find((step) => step.stage === 'verify')?.state).toBe('todo')
  })

  test("Claude's suggestion is shown but changes nothing until you choose", () => {
    const found = item({ projects: both(), work: [work({ demoCheckAdvice: { on: false, why: 'backend refactor' } })] })
    expect(found.demoCheck).toMatchObject({ on: true, chosen: null, advice: { on: false, why: 'backend refactor' }, skipped: null })
    expect(found.track.find((step) => step.stage === 'verify')?.state).not.toBe('skipped')
  })

  test('a check Autopilot already started is watched, not skipped', () => {
    const started = job({ kind: 'devtest', subject: 'AB-1', state: 'running', action: 'feature-check', createdAt: ago(1), startedAt: ago(1), finishedAt: null })
    expect(item({ projects: both(), jobs: [started] }).next.more).toEqual([])
  })

  test('the dev test of a bug keeps its own skip', () => {
    const found = item({ projects: both() })
    expect(found.next.more.map((action) => action.do)).toEqual(['skip-check'])
  })
})

describe('parts that were added in the chat', () => {
  const at = ago(200)
  const planned: Slice[] = [{ id: 'S1', title: 'First', lane: 'go', dependsOn: [], tasks: 1, summary: '' }]
  const opened = (name: string, over = {}) => ({ name, machine: 'vm', branch: `${name}-late-idea`, at, ...over })
  const build = (over: Partial<WorkFacts> = {}) => work({ slices: planned, guided: true, launch: { mode: 'herdr', parallel: 'fit', started: ['S1'], at }, sessions: [opened('ab-1-s1'), opened('ab-1-s2')], buildMarks: { S1: { state: 'done', pr: 1, note: '' } }, ...over })
  const first = merged(1, 5, { title: 'S1 First [AB-1]' })
  const terminal = (state: 'working' | 'asks' | 'stopped', over = {}) => ({ machines: ['vm'], terminals: [{ machine: 'vm', name: 'ab-1-s2', folder: null, state, lastAt: ago(190), questions: [], askedAt: null, askId: null, about: null, ...over }] })
  const seen = (over: Partial<World> = {}) => item({ projects: [project([first])], work: [build()], ...over })
  const added = (found: ReturnType<typeof item>) => found.rows.find((row) => row.label === 'Part 2')

  test('it is a row, and Ship and Verify are not passed while it is open', () => {
    const found = seen({ terminals: terminal('working') })
    expect(added(found)).toMatchObject({ kind: 'slice', title: 'Late idea', statusText: 'Building', tone: 'moving' })
    expect(found.stage).toBe('build')
    expect(found.track.find((step) => step.label === 'Ship')?.state).not.toBe('passed')
    expect(wholeFeatureDone(project([first]), [build()])).toBeNull()
  })

  test('a question in its terminal is yours, with the question in the row', () => {
    const found = seen({ terminals: terminal('asks', { questions: [{ question: 'Delete the old field?', options: ['Delete it', 'Keep it'] }], askedAt: ago(18) }) })
    expect(added(found)).toMatchObject({ statusText: 'Waits for you', tone: 'you', filter: 'you', detail: 'Delete the old field? · asked 18 h ago on vm', action: { label: 'Answer…', do: 'terminal', data: { part: 'S2' } } })
    expect(found.next).toMatchObject({ who: 'you', text: 'Next: you, answer Claude on Part 2' })
    expect(found.next.sub).not.toContain('waiting for the part before')
    const long = seen({ terminals: terminal('asks', { questions: [{ question: 'Long words '.repeat(60), options: [] }] }) })
    expect(added(long)?.detail.length).toBeLessThan(220)
  })

  test('one that went quiet or whose terminal is closed is stuck, and says since when', () => {
    expect(added(seen({ terminals: terminal('stopped') }))).toMatchObject({ statusText: 'Stuck', tone: 'stopped', detail: 'Claude stopped without a PR · quiet for 8 days on vm', action: { label: 'Look…', do: 'terminal', data: { part: 'S2' } } })
    expect(added(seen({ terminals: { machines: ['vm'], terminals: [] } }))).toMatchObject({ statusText: 'Stuck', detail: 'its conversation on vm is closed and there is no PR · started 8 days ago' })
  })

  test('a machine that said nothing yet does not make it stuck', () => {
    expect(added(seen())).toMatchObject({ statusText: 'Building', detail: 'vm · building 8 days' })
  })

  test('its pull request takes its place, and a part you do not need is gone', () => {
    const own = merged(2, 3, { title: 'Late idea [AB-1]', headRef: 'ab-1-s2-late-idea' })
    expect(seen({ projects: [project([first, own])] }).rows.map((row) => [row.kind, row.label])).toEqual([['pr', 'Part 1'], ['pr', 'Part 2']])
    expect(seen({ projects: [project([first, { ...own, bug: true }])] }).rows.map((row) => row.kind)).toEqual(['pr'])
    expect(seen({ work: [build({ droppedParts: ['S2'] })] }).rows.map((row) => row.kind)).toEqual(['pr'])
  })

  test('a planned part whose terminal asks is yours too', () => {
    const both: Slice[] = [...planned, { ...planned[0], id: 'S2', title: 'Second' }]
    const found = seen({ work: [build({ slices: both, launch: { mode: 'herdr', parallel: 'fit', started: ['S1', 'S2'], at } })], terminals: terminal('asks') })
    expect(added(found)).toMatchObject({ title: 'Second', statusText: 'Waits for you', detail: 'Claude asks you something · asked 8 days ago on vm' })
  })
})

describe('what waits on you, in one order', () => {
  test('the first line is the Next card, and what the app does is not in it', () => {
    const found = item({ projects: [project(seven)] })
    expect(found.todo[0]).toMatchObject({ title: 'Answer Claude on Part 3 #3', action: found.next.action })
    expect(found.todo.some((row) => 'title' in row && row.title.includes('#2'))).toBe(false)
  })

  test('a pull request that is still open while its bug is closed is there to merge or close', () => {
    const loose = pr(9, { bug: true, tickets: ['AB-9'] })
    const over = (stateType: string) => item({ projects: [project([merged(1, 5), loose], [ticket('AB-9', { bug: true, stateType })])] }).todo
    expect(over('completed')).toContainEqual(expect.objectContaining({ title: 'Merge or close #9', detail: 'AB-9 is closed already, and this pull request is still open' }))
    expect(over('started').some((row) => 'title' in row && row.title.startsWith('Merge or close'))).toBe(false)
  })
})
