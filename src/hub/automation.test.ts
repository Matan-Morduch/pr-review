import { describe, expect, it } from 'vitest'
import { afterRolloutCheck, attentionOf, DEFAULT_SETTINGS, demoProgress, type BoardJob, bugCard, firstCheckAt, newBugs, noticesOf, parseRolloutAnswer, recheckedRollout, type Rollout, withBugsSeen, worthShowing, isEscalation } from './automation'

const bug = (id: string, stateType = 'started') => ({ id, title: `Bug ${id}`, stateType })

describe('bug tickets', () => {
  it('does not announce the bugs that already existed when a project is first checked', () => {
    const known = withBugsSeen({}, [bug('A-1'), bug('A-2')], '2026-12-02T10:00:00.000Z', true)
    expect(newBugs(known, [bug('A-1'), bug('A-2')])).toEqual([])
  })

  it('announces a bug that appears on a later check, until it is marked seen', () => {
    const first = withBugsSeen({}, [bug('A-1')], '2026-12-02T10:00:00.000Z', true)
    const later = withBugsSeen(first, [bug('A-1'), bug('A-3')], '2026-12-02T10:30:00.000Z', false)
    expect(newBugs(later, [bug('A-1'), bug('A-3')]).map((entry) => entry.id)).toEqual(['A-3'])
    expect(newBugs({ ...later, 'A-3': { ...later['A-3'], seenAt: '2026-12-02T11:00:00.000Z' } }, [bug('A-3')])).toEqual([])
  })

  it('stops announcing a bug once its ticket is done or cancelled', () => {
    const known = withBugsSeen(withBugsSeen({}, [], '2026-12-02T10:00:00.000Z', true), [bug('A-3')], '2026-12-02T10:30:00.000Z', false)
    expect(newBugs(known, [bug('A-3', 'completed')])).toEqual([])
    expect(newBugs(known, [bug('A-3', 'canceled')])).toEqual([])
  })
})

describe('parseRolloutAnswer', () => {
  it('reads the last JSON line of the answer', () => {
    expect(parseRolloutAnswer('Checked mgmt-api.\n{"deployed": true, "detail": "mgmt-api runs abc123"}')).toEqual({ deployed: true, detail: 'mgmt-api runs abc123' })
  })

  it('reads "could not check"', () => {
    expect(parseRolloutAnswer('{"deployed": null, "detail": "kubectl could not reach the cluster"}')).toEqual({ deployed: null, detail: 'kubectl could not reach the cluster' })
  })

  it('answers nothing when there is no such line', () => {
    expect(parseRolloutAnswer('I think it is deployed.')).toBeNull()
  })
})

const merged = '2026-12-02T10:00:00.000Z'
const rollout = (change: Partial<Rollout> = {}): Rollout => ({
  id: 'acme/shop#7',
  ticket: 'SHOP-1',
  repo: 'acme/shop',
  number: 7,
  title: 'Fix totals',
  bugTickets: ['SHOP-9'],
  mergeSha: 'a'.repeat(40),
  mergedAt: merged,
  state: 'waiting',
  note: '',
  checks: 0,
  blockedChecks: 0,
  lastCheckAt: null,
  nextCheckAt: merged,
  dismissed: false,
  ...change,
})
const at = (minutesAfterMerge: number) => Date.parse(merged) + minutesAfterMerge * 60_000

describe('afterRolloutCheck', () => {
  it('waits a few minutes after the merge before the first check', () => {
    expect(firstCheckAt(merged, at(1))).toBe('2026-12-02T10:08:00.000Z')
    expect(firstCheckAt(merged, at(60))).toBe('2026-12-02T11:00:00.000Z')
  })

  it('is done once the commit is on demo', () => {
    expect(afterRolloutCheck(rollout(), { deployed: true, detail: 'mgmt-api runs it' }, null, at(20))).toMatchObject({ state: 'on-demo', checks: 1, note: 'mgmt-api runs it' })
  })

  it('checks again in 10 minutes while it is not there yet, then every 30 minutes', () => {
    expect(afterRolloutCheck(rollout(), { deployed: false, detail: 'still on the old image' }, null, at(20))).toMatchObject({ state: 'waiting', nextCheckAt: '2026-12-02T10:30:00.000Z' })
    expect(afterRolloutCheck(rollout({ checks: 12 }), { deployed: false, detail: '' }, null, at(180))).toMatchObject({ state: 'waiting', nextCheckAt: '2026-12-02T13:30:00.000Z' })
  })

  it('gives up a day after the merge', () => {
    expect(afterRolloutCheck(rollout({ checks: 40 }), { deployed: false, detail: '' }, null, at(25 * 60))).toMatchObject({ state: 'gave-up' })
  })

  it('says why when it could not check, tries again later, and gives up after four such tries', () => {
    const blocked = afterRolloutCheck(rollout(), { deployed: null, detail: 'kubectl could not reach the cluster' }, null, at(20))
    expect(blocked).toMatchObject({ state: 'blocked', note: 'could not check: kubectl could not reach the cluster', blockedChecks: 1, nextCheckAt: '2026-12-02T10:50:00.000Z' })
    expect(afterRolloutCheck(rollout({ state: 'blocked', blockedChecks: 3 }), null, 'ssh failed', at(120))).toMatchObject({ state: 'gave-up', note: 'could not check: ssh failed' })
  })

  it('keeps a blocked notice dismissed while it stays blocked', () => {
    expect(afterRolloutCheck(rollout({ state: 'blocked', blockedChecks: 1, dismissed: true }), null, 'ssh failed', at(60)).dismissed).toBe(true)
  })
})

describe('noticesOf', () => {
  it('tells about new bug tickets and about fixes that reached demo', () => {
    const notices = noticesOf([{ ticket: 'SHOP-1', fresh: [{ id: 'SHOP-9', title: 'Totals wrong' }] }, { ticket: 'SHOP-2', fresh: [] }], [rollout({ state: 'on-demo' }), rollout({ id: 'acme/shop#8', number: 8 })])
    expect(notices.map((notice) => `${notice.level} ${notice.title}`)).toEqual(['warning 1 new bug ticket under SHOP-1', 'info The fix in #7 is on demo'])
    expect(notices[1].text).toBe('SHOP-9: ready to be dev tested.')
  })

  it('says nothing about a dismissed rollout', () => {
    expect(noticesOf([], [rollout({ state: 'on-demo', dismissed: true })])).toEqual([])
  })
})

describe('bug board', () => {
  const ticket = (state = 'Failed QA', prs: number[] = []) => ({ id: 'A-1', state, prs })
  const job = (kind: string, state: BoardJob['state'], result: Record<string, unknown> | null = null, subject = 'A-1', input: Record<string, string> = {}): BoardJob => ({ id: `${kind}-${state}`, kind, subject, state, input, result })

  it('starts a bug nobody touched in the first column', () => {
    expect(bugCard(ticket(), [], {}).step).toBe('new')
  })

  it('keeps a bug in its column while Claude works on it, and says so', () => {
    const card = bugCard(ticket(), [job('investigate', 'running')], {})
    expect(card.step).toBe('new')
    expect(card.working?.kind).toBe('investigate')
  })

  it('moves a bug on once its cause is known', () => {
    const card = bugCard(ticket(), [job('investigate', 'done', { area: 'backend', sure: true })], {})
    expect(card.step).toBe('investigated')
    expect(card.finding?.result?.area).toBe('backend')
  })

  it('ignores the jobs of other bugs', () => {
    expect(bugCard(ticket(), [job('investigate', 'done', { area: 'backend' }, 'A-2')], {}).step).toBe('new')
  })

  it('shows a bug with an open pull request as in review, also when the app does not know the pull request', () => {
    expect(bugCard(ticket('Failed QA', [7]), [], { 7: 'open' }).step).toBe('review')
    expect(bugCard(ticket('Failed QA', [7]), [], {}).step).toBe('review')
  })

  it('shows a bug whose fix is merged as on the way to demo', () => {
    expect(bugCard(ticket('Failed QA', [7]), [], { 7: 'merged' }).step).toBe('demo')
  })

  it('does not count a closed pull request as a fix', () => {
    expect(bugCard(ticket('Failed QA', [7]), [], { 7: 'closed' }).step).toBe('new')
  })

  it('puts a bug that waits for QA, or was handed over, in the last column', () => {
    expect(bugCard(ticket('Ready for QA', [7]), [], { 7: 'merged' }).step).toBe('others')
    expect(bugCard(ticket(), [job('handover', 'done', { done: true })], {}).step).toBe('others')
    expect(bugCard(ticket(), [job('handover', 'done', { done: false })], {}).step).toBe('new')
  })

  it('ties a check on demo to the bugs it names', () => {
    expect(bugCard(ticket('Failed QA', [7]), [job('verify', 'running', null, '#7', { bugs: 'A-1, A-9' })], { 7: 'merged' }).working?.kind).toBe('verify')
  })

  it('leaves switch flips out of the activity list', () => {
    expect(worthShowing({ at: '', ticket: 'A', text: 'Automatic actions turned on' })).toBe(false)
    expect(worthShowing({ at: '', ticket: 'A', text: 'New bug ticket A-1: x' })).toBe(true)
  })
})

describe('what on the board needs you', () => {
  const ticket = (state = 'Failed QA', prs: number[] = []) => ({ id: 'A-1', state, prs })
  const job = (kind: string, state: BoardJob['state'], result: Record<string, unknown> | null = null): BoardJob => ({ id: `${kind}-${state}`, kind, subject: 'A-1', state, input: {}, result })
  const need = (jobs: BoardJob[], automatic: boolean, prs: number[] = [], lastNeedsYou = false, state = 'Failed QA') => attentionOf(bugCard(ticket(state, prs), jobs, {}), automatic, 'Dana', lastNeedsYou)

  it('moves a bug to review as soon as its fix opened a pull request, before Linear knows the link', () => {
    const card = bugCard(ticket(), [job('fix', 'done', { prUrl: 'https://github.com/acme/mono/pull/41' })], {})
    expect([card.step, card.openPrs]).toEqual(['review', [41]])
  })

  it('asks you to review an open fix', () => {
    expect(need([], true, [7])).toBe('review the fix')
  })

  it('asks nothing while Claude works, while it waits for QA, or while the app will take the next step itself', () => {
    expect(need([job('investigate', 'running')], false)).toBeNull()
    expect(need([], false, [], false, 'Ready for QA')).toBeNull()
    expect(need([], true)).toBeNull()
    expect(need([job('investigate', 'done', { area: 'backend', sure: true })], true)).toBeNull()
  })

  it('asks you to start things when the app does not act by itself', () => {
    expect(need([], false)).toBe('not started')
    expect(need([job('investigate', 'done', { area: 'backend', sure: true })], false)).toBe('start the fix')
    expect(need([job('investigate', 'done', { area: 'frontend', sure: true })], false)).toBe('hand it over')
  })

  it('asks you to decide when Claude could not tell', () => {
    expect(need([job('investigate', 'done', { area: 'unclear', sure: false })], true, [], true)).toBe('Claude is not sure, decide')
  })

  it('tells you about a failed run', () => {
    expect(need([job('investigate', 'failed')], true, [], true)).toBe('the last run failed')
  })
})

describe('the way of a merged fix to QA', () => {
  const rollout = (state: Rollout['state'], note = 'two services still roll out') => ({ state, note, mergedAt: '2026-12-03T13:05:00.000Z', lastCheckAt: null, nextCheckAt: '2026-12-03T14:00:00.000Z' })
  const check = (state: BoardJob['state'], fixed?: boolean | null): BoardJob => ({ id: 'v', kind: 'verify', subject: '#7', state, input: {}, result: fixed === undefined ? null : { fixed, detail: 'what was seen' } })
  const states = (steps: ReturnType<typeof demoProgress>) => steps.map((step) => step.state)

  it('shows the fix still rolling out as the current step', () => {
    const steps = demoProgress(rollout('waiting'), null, 'Failed QA')
    expect(states(steps)).toEqual(['done', 'now', 'later', 'later'])
    expect(steps[1].note).toContain('two services still roll out')
  })

  it('warns when the test runs before the fix was seen on demo', () => {
    expect(demoProgress(rollout('waiting'), check('running'), 'Failed QA')[2].note).toContain('may be about the old code')
  })

  it('shows a passed test and the moved ticket as done', () => {
    const steps = demoProgress(rollout('on-demo'), check('done', true), 'Ready for QA')
    expect(states(steps)).toEqual(['done', 'done', 'done', 'done'])
    expect(steps[3].title).toBe('Ticket moved to Ready for QA')
  })

  it('tells a bug that is still there apart from a test that could not run', () => {
    expect(demoProgress(rollout('on-demo'), check('done', false), 'Failed QA')[2].title).toBe('Dev tested on demo: the bug is still there')
    expect(demoProgress(rollout('on-demo'), check('done', null), 'Failed QA')[2].title).toBe('Dev test on demo could not run')
  })

  it('says so when nobody watches the merge', () => {
    expect(demoProgress(null, null, 'Failed QA')[1].note).toContain('not watching')
  })
})

describe('a merged fix whose dev test passed', () => {
  const waiting = { state: 'waiting' as const, note: 'old pods shutting down', mergedAt: '', lastCheckAt: null, nextCheckAt: '' }
  const passed: BoardJob = { id: 'v', kind: 'verify', subject: '#7', state: 'done', input: {}, result: { fixed: true, detail: 'seen working', moved: ['A-1 -> Ready for QA'] } }

  it('counts as on demo even when the rollout watch has not caught up', () => {
    const steps = demoProgress(waiting, passed, 'Failed QA')
    expect(steps.map((step) => step.state)).toEqual(['done', 'done', 'done', 'done'])
    expect(steps[1].title).toBe('Reached demo')
  })

  it('shows the ticket as moved from what the test did, before Linear is read again', () => {
    expect(demoProgress(waiting, passed, 'Failed QA')[3].title).toBe('Ticket moved to Ready for QA')
  })
})

describe('a bug with another part still open', () => {
  const waiting = { state: 'on-demo' as const, note: 'live', mergedAt: '', lastCheckAt: null, nextCheckAt: '' }
  const passed: BoardJob = { id: 'v', kind: 'verify', subject: '#7', state: 'done', input: { bugs: 'A-1' }, result: { fixed: true, detail: 'backend ok', moved: [] } }

  it('says the ticket stays and what it waits for', () => {
    const steps = demoProgress(waiting, passed, 'Failed QA', 'the frontend part by Dana')
    expect(steps[2].title).toBe('Dev tested on demo: this part works')
    expect(steps[3].title).toBe('Ticket stays where it is: waits for the frontend part by Dana')
  })

  it('waits with the teammates once its own part is merged and tested', () => {
    expect(bugCard({ id: 'A-1', state: 'Failed QA', prs: [7] }, [passed], { 7: 'merged' }, 'the frontend part').step).toBe('others')
    expect(bugCard({ id: 'A-1', state: 'Failed QA', prs: [7] }, [passed], { 7: 'merged' }).step).toBe('devtest')
  })

  it('waits for demo after the merge, then moves to the dev test column', () => {
    const bug = { id: 'A-1', state: 'In Progress', prs: [7] }
    expect(bugCard(bug, [], { 7: 'merged' }).step).toBe('demo')
    const onDemo = bugCard(bug, [], { 7: 'merged' }, null, new Set(), true)
    expect(onDemo.step).toBe('devtest')
    expect(attentionOf(onDemo, false, null, false)).toBe('dev test it')
  })

  it('blames the dev test only when a dev test ran, not an unseen fix', () => {
    const bug = { id: 'A-1', state: 'Backlog', prs: [7] }
    const fixed: BoardJob = { id: 'f', kind: 'fix', subject: 'A-1', state: 'done', input: {}, result: { prUrl: 'https://github.com/acme/mono/pull/7' } }
    const waitingForDemo = bugCard(bug, [fixed], { 7: 'merged' })
    expect(waitingForDemo.step).toBe('demo')
    expect(attentionOf(waitingForDemo, true, null, true)).toBeNull()
    expect(attentionOf(waitingForDemo, false, null, true)).toBe('dev test it, the app is not watching this merge')
    const failed: BoardJob = { ...passed, result: { fixed: false, detail: 'still there' } }
    expect(attentionOf(bugCard(bug, [fixed, failed], { 7: 'merged' }), true, null, true)).toBe('the dev test did not pass')
  })

  it('does not ask you to review a teammate pull request, and says when their part is merged', () => {
    const theirs = new Set([9])
    const bug = { id: 'A-1', state: 'In Progress', prs: [9, 7] }
    const waiting = bugCard(bug, [passed], { 7: 'merged', 9: 'open' }, 'the frontend part', theirs)
    expect([waiting.step, waiting.openPrs, waiting.teamOpen, waiting.otherPartMerged]).toEqual(['others', [], [9], false])
    expect(attentionOf(waiting, true, 'Dana', false)).toBeNull()
    const merged = bugCard(bug, [passed], { 7: 'merged', 9: 'merged' }, 'the frontend part', theirs)
    expect([merged.step, merged.mergedPrs, merged.teamMerged]).toEqual(['others', [7], [9]])
    expect(attentionOf(merged, true, 'Dana', false)).toBe('the other part is merged (#9), end the hold')
    expect(bugCard({ id: 'A-1', state: 'In Progress', prs: [9] }, [], { 9: 'open' }, null, theirs).step).toBe('others')
    expect(bugCard(bug, [], { 7: 'open', 9: 'merged' }, null, theirs).step).toBe('review')
  })
})

describe('recheckedRollout', () => {
  it('puts a rollout the app gave up on back in line, due now', () => {
    const gaveUp = { state: 'gave-up', note: 'not on demo a day after the merge.', blockedChecks: 2, nextCheckAt: '2026-01-01T00:00:00.000Z', dismissed: false } as Rollout
    const again = recheckedRollout(gaveUp, Date.parse('2026-01-03T10:00:00.000Z'))
    expect([again.state, again.blockedChecks, again.nextCheckAt]).toEqual(['waiting', 0, '2026-01-03T10:00:00.000Z'])
  })
})

describe('project settings', () => {
  it('runs the automatic actions unless you turn them off', () => {
    expect(DEFAULT_SETTINGS.auto).toBe(true)
  })
})

describe('CS escalations in the demo progress', () => {
  const onDemo: Rollout = { id: 'o/r#1', ticket: 'ANCR-1', repo: 'o/r', number: 1, title: '', bugTickets: ['ANCR-2'], mergeSha: 'abc', mergedAt: '2026-12-09T10:00:00Z', state: 'on-demo', note: 'on demo', checks: 1, blockedChecks: 0, lastCheckAt: null, nextCheckAt: '2026-12-09T10:05:00Z', dismissed: false }

  it('knows an escalation by its label', () => {
    expect([isEscalation(['Bug', 'CS Escalation']), isEscalation(['Bug']), isEscalation(undefined)]).toEqual([true, false, false])
  })

  it('says an escalation stays In Progress instead of moving to Ready for QA', () => {
    expect(demoProgress(onDemo, null, 'In Progress', null, 'escalation')[3]).toEqual({
      title: 'Ticket stays In Progress',
      state: 'later',
      note: 'A CS escalation never goes to Ready for QA. Move it to Done yourself when all its work is done.',
    })
  })

  it('says Done when the creator does not QA', () => {
    expect(demoProgress(onDemo, null, 'In Progress', null, 'Done')[3]).toEqual({
      title: 'Ticket moves to Done',
      state: 'later',
      note: 'Now: In Progress. It moves after a dev test that passed: whoever opened it is not one of the people whose bugs go to Ready for QA.',
    })
  })

  it('still shows Done when the escalation was closed', () => {
    expect(demoProgress(onDemo, null, 'Done', null, 'escalation')[3]).toEqual({ title: 'Ticket moved to Done', state: 'done', note: '' })
  })
})

describe('a dev test that is running', () => {
  const rollout = { state: 'on-demo' as const, note: 'on demo', mergedAt: '2026-12-09T10:00:00Z', lastCheckAt: null, nextCheckAt: '2026-12-09T10:05:00Z' }
  const running = (steps: BoardJob['steps']): BoardJob => ({ id: 'v', kind: 'verify', subject: '#7', state: 'running', input: {}, result: null, steps })

  it('shows the step it is on, with its last note', () => {
    const steps = [
      { label: 'Fix on demo', state: 'done', note: 'on abf9ff5' },
      { label: 'Test plan', state: 'done', note: '2 cases' },
      { label: 'Green on this machine', state: 'done', note: 'TC-001 and TC-002 pass' },
      { label: 'CI runs', state: 'done', note: 'run 2 of 3: failed at resume' },
      { label: 'Ticket updated', state: 'now', note: '' },
    ]
    expect(demoProgress(rollout, running(steps), 'In Progress')[2].note).toBe('CI runs: run 2 of 3: failed at resume')
  })

  it('falls back to the plain line without steps', () => {
    expect(demoProgress(rollout, running(null), 'In Progress')[2].note).toBe('Claude is following the steps of the ticket on demo.')
  })
})
