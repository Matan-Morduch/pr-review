import { describe, expect, it } from 'vitest'
import { PR_STATE_ORDER, type PrFacts, prState, type PrStateId, SHAPE_MARK, walksInBar, whileAway } from './prState'

const quiet: PrFacts = { state: 'open', mine: true, questions: 0, approval: 'none', hasSession: true, allViewed: false, started: true, requests: 0, order: { step: 3, steps: 5, viewed: 2, cycle: 1 } }
const ready: PrFacts = { ...quiet, allViewed: true }

describe('a mono frontend PR with a preview', () => {
  const preview = { tested: false }
  it('approving tests it on the preview instead of queueing the merge, for any author', () => {
    expect(prState({ ...ready, preview })).toMatchObject({ id: 'in-review', primary: { id: 'approve-test', label: 'Approve · test on preview', menu: [{ id: 'approve' }] } })
    expect(prState({ ...ready, mine: false, preview }).primary).toMatchObject({ id: 'approve-test' })
    expect(prState(ready).primary).toMatchObject({ id: 'approve-merge' })
  })
  it('a commit whose test is green is approved and merged at once; one with bugs is only approved', () => {
    expect(prState({ ...ready, preview: { tested: true, passed: true } }).primary).toMatchObject({ id: 'approve-merge' })
    expect(prState({ ...ready, preview: { tested: true } }).primary).toMatchObject({ id: 'approve', label: 'Approve' })
    expect(prState({ ...quiet, approval: 'current', preview: { tested: true, passed: true } }).primary).toMatchObject({ id: 'merge' })
  })
  it('once approved, it offers the test until there is one, and never Merge when ready', () => {
    expect(prState({ ...quiet, approval: 'current', preview })).toMatchObject({ id: 'approved', primary: { id: 'preview-test', label: 'Test on preview' } })
    expect(prState({ ...quiet, approval: 'current', preview: { tested: true } })).toMatchObject({ id: 'approved', primary: { id: 'open-preview' }, sub: 'Merge is in the Preview test tab' })
    expect(prState({ ...quiet, approval: 'current', openParent: 14736, preview }).side.map((action) => action.id)).not.toContain('merge')
  })
})

const rows: [PrStateId, Partial<PrFacts>, string, string | null, string[]][] = [
  ['machine-down', { machineDown: { name: 'dev-vm' } }, 'The machine does not answer', 'Check again', ['Move to another machine…']],
  ['run-stopped', { stoppedRun: { what: 'Your review' } }, 'Claude was stopped by a restart', 'Continue', ['See what happened']],
  ['run-failed', { failedRun: { what: 'Your review', error: 'boom', canRetry: true } }, 'Claude could not finish', 'Try again', ['See what happened']],
  ['checks-failed', { checks: { state: 'failed' } }, 'Checks failed', 'Try again', []],
  ['merge-stopped', { merge: { state: 'stopped', note: 'needs a decision' }, approval: 'current' }, 'Merge stopped', 'Try again', ['Tell Claude how', 'Stop merging']],
  ['update-stopped', { updateStopped: { note: 'conflict in return.go' } }, 'Update stopped · conflict', 'Let Claude resolve it', []],
  ['parent-merged', { parentMerged: { pr: 'Part 2', parent: 'Part 1', parentNumber: 1, base: 'master' } }, 'Needs an update', 'Update to master', []],
  ['order-failed', { order: null, orderFailed: { error: 'no json' } }, 'The review could not be prepared', 'Prepare again…', ['See what happened']],
  ['question', { questions: 2 }, 'Question from Claude', 'Answer (2)', []],
  ['replies', { replies: { done: 5, total: 6 } }, 'Replies to read', 'Read replies', []],
  ['teammate-changes', { teammateChanges: ['dana'] }, 'Changes requested by a teammate', 'Open the requests', []],
  ['changed', { approval: 'changed' }, 'Changed since approval', 'Review changes', ['Approve again']],
  ['held', { held: { reason: 'a rebase is in progress', waitsFor: 'branch' }, requests: 2 }, 'Waiting for the branch', 'Check now', ['Send anyway', 'Stop waiting']],
  ['session-busy', { sessionBusy: { what: 'used from a terminal' } }, 'Claude is busy', null, ['Watch']],
  ['working', { working: { what: '', forMs: 4 * 60_000, tools: 23 } }, 'Claude is working', null, ['Watch']],
  ['ordering', { order: null, ordering: { progress: 'about 2 min left' } }, 'Claude prepares the review', null, ['Stop']],
  ['needs-session', { order: null, hasSession: false, sessionWanted: 'Claude has 2 conversations in this PR’s folder' }, 'Claude needs a place to work', 'Choose where Claude works', []],
  ['checks-running', { order: null, started: false, checks: { state: 'running' }, preReview: 'running' }, 'Checks are running · Claude checks it first', 'Prepare the review', ['Stop Claude’s check']],
  ['no-order', { order: null }, 'Not prepared yet', 'Prepare the review', []],
  ['ready-to-send', { requests: 4 }, 'Ready to send', 'Send review (4)', ['Prepare again…']],
  ['in-review', {}, 'In review', 'Viewed, next step', ['Prepare again…']],
  ['waiting-parent', { approval: 'current', openParent: 14736 }, 'Waits for #14736', 'Open #14736', ['Merge when ready']],
  ['waiting-approval', { approval: 'current', needsApproval: true, merge: { state: 'queued', note: 'x' } }, 'Waits for a teammate’s approval', null, ['Stop merging']],
  ['draft', { state: 'draft', approval: 'current' }, 'Draft', 'Merge when ready', []],
  ['approved', { approval: 'current' }, 'Approved', 'Merge when ready', []],
  ['merging', { approval: 'current', merge: { state: 'queued', note: 'waits for #14736 to merge first' } }, 'Merging', null, ['Stop merging']],
  ['merged', { state: 'merged', next: 14738 }, 'Merged', 'Next: #14738', []],
  ['closed', { state: 'closed', next: 14738 }, 'Closed', null, []],
]

describe('the state of a PR', () => {
  it.each(rows)('%s', (id, facts, label, primary, side) => {
    const state = prState({ ...quiet, ...facts })
    expect([state.id, state.label, state.primary?.label ?? null, state.side.map((action) => action.label)]).toEqual([id, label, primary, side])
    expect(SHAPE_MARK[state.shape]).toBeTruthy()
  })

  it('has a row for every state, in the order of the design', () => {
    expect(rows.map(([id]) => id)).toEqual([...PR_STATE_ORDER])
  })

  const blocking = rows.slice(0, 13)
  it.each(blocking.slice(0, -1).map((row, at) => [row, blocking[at + 1]] as const))('the earlier one wins and the other is a note', ([first, firstFacts], [, secondFacts, secondLabel]) => {
    const both = prState({ ...quiet, ...secondFacts, ...firstFacts })
    expect(both.id).toBe(first)
    expect(both.more.map((row) => row.label)).toContain(secondLabel)
  })

  it('offers the split approve once every step is viewed', () => {
    const state = prState(ready)
    expect(state.sub).toBe('All 5 steps viewed')
    expect(state.primary).toMatchObject({ label: 'Approve and merge', menu: [{ label: 'Approve only' }] })
    expect(prState({ ...ready, mine: false }).primary).toMatchObject({ id: 'approve', label: 'Approve' })
  })

  it('says a question you talked through is discussed, not untouched', () => {
    const one = prState({ ...quiet, questions: 1, questionsDiscussed: 1 })
    expect([one.id, one.label, one.sub, one.primary?.label]).toEqual(['question', 'Question discussed, not answered', 'You talked it through · the answer goes with Send review', 'Answer (1)'])
    const both = prState({ ...quiet, questions: 3, questionsDiscussed: 1 })
    expect([both.label, both.sub]).toEqual(['Questions from Claude', '2 to answer · 1 discussed, not sent · Claude changed nothing for them and waits'])
    expect(prState({ ...quiet, questions: 2, questionsDiscussed: 2 }).label).toBe('2 questions discussed, not answered')
  })

  it('asks for a session only when something needs one', () => {
    expect(prState({ ...quiet, order: null, hasSession: false })).toMatchObject({ id: 'no-order', more: [] })
  })

  it('what you asked for wins over checks that run', () => {
    const asked = prState({ ...quiet, order: null, started: false, hasSession: false, sessionWanted: 'No checkout yet', checks: { state: 'running' } })
    expect([asked.id, asked.primary?.id]).toEqual(['needs-session', 'pick-session'])
  })

  it('a step you viewed before is not marked again', () => {
    expect(prState({ ...quiet, order: { step: 3, steps: 5, viewed: 2, stepViewed: true, cycle: 1 } }).primary?.label).toBe('Next step')
  })

  it('the walk is in the bar or in the head of the step, never in both', () => {
    expect(walksInBar(prState(quiet))).toBe(true)
    for (const facts of [{ questions: 1 }, { requests: 1 }, { replies: { done: 1, total: 1 } }, { allViewed: true }, { approval: 'current' }, { state: 'merged' }] as const) expect(walksInBar(prState({ ...quiet, ...facts }))).toBe(false)
  })

  it('changed since approval: with the steps on screen the button walks them, it does not open what is open', () => {
    const changed = { ...quiet, approval: 'changed' as const, stepsOnScreen: true }
    const walking = prState(changed)
    expect([walking.id, walking.primary?.label, walking.sub]).toEqual(['changed', 'Viewed, next step', 'New commits landed after you approved · Step 3 of 5 · 2 viewed'])
    expect(walksInBar(walking)).toBe(true)
    expect(prState({ ...changed, allViewed: true })).toMatchObject({ primary: { id: 'approve-merge', label: 'Approve and merge' }, side: [] })
    expect(prState({ ...changed, allViewed: true, merge: { state: 'queued', note: 'waits for you' } })).toMatchObject({ primary: { id: 'approve-again' }, side: [{ id: 'stop-merging' }] })
    expect(prState({ ...changed, stepsOnScreen: false }).primary?.id).toBe('review-changes')
  })

  it('a run that just started does not count to zero', () => {
    expect(prState({ ...quiet, working: { what: '', forMs: 3000, tools: 0 } }).sub).toBe('3 s')
  })

  it('a teammate’s PR is for plain reading, with ordering on the side', () => {
    const theirs = { ...quiet, mine: false, hasSession: false, order: null, started: false }
    expect(prState(theirs)).toMatchObject({ id: 'in-review', primary: null, side: [{ id: 'order' }] })
    expect(prState({ ...theirs, author: 'omer-fs' }).sub).toBe('omer-fs’s PR')
    expect(prState({ ...theirs, allViewed: true })).toMatchObject({ primary: { id: 'approve', label: 'Approve' }, side: [] })
  })

  it('a draft says so but does not hide the review', () => {
    expect(prState({ ...ready, state: 'draft' })).toMatchObject({ id: 'in-review', more: [], sub: 'All 5 steps viewed · a draft until the app marks it ready' })
  })

  it('a queued draft is merging: the queue marks it ready', () => {
    expect(prState({ ...ready, state: 'draft', approval: 'current', merge: { state: 'queued', note: 'checks are running' } })).toMatchObject({ id: 'merging' })
  })

  it('requests can go out before every question is answered: from the list, not beside the first choice', () => {
    const state = prState({ ...quiet, questions: 1, requests: 2 })
    expect(state.side).toEqual([])
    expect(state.more).toMatchObject([{ id: 'ready-to-send', label: 'Ready to send', sub: '2 requests', actions: [{ label: 'Send review (2)' }, { id: 'reorder' }] }])
    expect(prState({ ...quiet, questions: 1, requests: 2, working: { what: '', forMs: 0, tools: 0 } }).more.map((row) => row.id)).toEqual(['working'])
  })

  it('once everything is read, approving is in the list when something else leads', () => {
    expect(prState({ ...ready, questions: 1 }).more).toMatchObject([{ id: 'in-review', sub: 'All 5 steps viewed', actions: [{ id: 'approve-merge' }, { id: 'approve' }, { id: 'reorder' }] }])
    expect(prState({ ...quiet, questions: 1 }).more).toEqual([])
  })

  it('a pre-review that runs can be stopped', () => {
    expect(prState({ ...quiet, order: null, started: false, preReview: 'running' }).side.map((action) => action.id)).toContain('stop-pre-review')
  })

  it('replies are read before the next order is followed', () => {
    const state = prState({ ...quiet, order: null, replies: { done: 1, total: 1 }, ordering: { progress: '' } })
    expect([state.id, state.more.map((row) => row.label)]).toEqual(['replies', ['Claude prepares the review']])
  })

  it('a merged PR says by whom, when and where it is, and leads to the project', () => {
    const merged = { ...quiet, state: 'merged' as const, ending: { by: 'dana', ago: '5 hours ago', into: 'master' }, project: 'ANCR-1 Return an invoice' }
    expect(prState(merged)).toMatchObject({ sub: 'by dana 5 hours ago · into master', shape: 'done', primary: null, side: [{ id: 'open-project' }] })
    expect(prState({ ...merged, demo: { state: 'waiting', note: '' } }).sub).toContain('on its way to demo')
    expect(prState({ ...merged, demo: { state: 'blocked', note: 'pods do not start' } })).toMatchObject({ sub: expect.stringContaining('not on demo: pods do not start'), side: [{ id: 'check-demo' }, { id: 'open-project' }] })
  })

  it('a run that still goes on after the merge can be watched', () => {
    expect(prState({ ...quiet, state: 'merged', working: { what: '', forMs: 0, tools: 0 } })).toMatchObject({ id: 'merged', more: [{ label: 'Claude is still working' }], side: [{ id: 'watch' }] })
  })

  // Whatever was true when it merged, a finished PR asks for nothing.
  it.each(rows.slice(0, -2))('%s is over once the PR is merged or closed', (_id, facts) => {
    for (const state of ['merged', 'closed'] as const) {
      const shown = prState({ ...quiet, ...facts, state })
      expect([shown.id, shown.shape, shown.primary]).toEqual([state, 'done', null])
      expect(shown.side.filter((action) => action.id !== 'watch')).toEqual([])
    }
  })

  it('a merged PR has nothing else to say', () => {
    expect(prState({ ...quiet, state: 'merged', questions: 3, requests: 2, checks: { state: 'failed' } })).toMatchObject({ id: 'merged', more: [], primary: null })
  })

  it('leaves failed checks to the merge queue and to a running turn', () => {
    expect(prState({ ...quiet, approval: 'current', merge: { state: 'queued', note: '' }, checks: { state: 'failed' } })).toMatchObject({ id: 'merging', more: [{ label: 'Checks failed' }] })
    expect(prState({ ...quiet, checks: { state: 'failed', beingFixed: true }, working: { what: '', forMs: 0, tools: 0 } })).toMatchObject({ id: 'working', more: [{ label: 'Checks failed' }] })
  })

  it('a review held for the branch says why beside any state, and offers what does something instead of a Send review that checks again in silence', () => {
    const state = prState({ ...quiet, replies: { done: 0, total: 2 }, requests: 2, held: { reason: '10 files have uncommitted changes', waitsFor: 'branch' } })
    expect(state.id).toBe('replies')
    const row = state.more.find(({ id }) => id === 'held')
    expect(row?.sub).toContain('10 files have uncommitted changes')
    expect(row?.actions.map((action) => action.label)).toEqual(['Check now', 'Send anyway', 'Stop waiting'])
    expect(state.more.map(({ id }) => id)).not.toContain('ready-to-send')
  })

  it('a review waiting for a busy session says it goes out by itself', () => {
    const state = prState({ ...quiet, requests: 1, held: { reason: 'the session is in use', waitsFor: 'session' } })
    expect([state.id, state.side.map((action) => action.id)]).toEqual(['session-busy', ['watch', 'stop-waiting']])
    expect(state.sub).toContain('1 request sent by itself when it is free')
  })

  it('says where you are and how many steps you viewed, and no request when there is none', () => {
    const order = { step: 1, steps: 7, viewed: 2, cycle: 1 }
    expect(prState({ ...quiet, order }).sub).toBe('Step 1 of 7 · 2 viewed')
    expect(prState({ ...quiet, order: { ...order, viewed: 0 } }).sub).toBe('Step 1 of 7')
    expect(prState({ ...quiet, allViewed: true, order: { ...order, steps: 1, viewed: 1 } }).sub).toBe('The only step is viewed')
  })

  it('never offers to mark a step viewed that is not on screen', () => {
    const state = prState(quiet)
    expect(whileAway(state, true)).toBe(state)
    expect(whileAway(state, false).primary).toMatchObject({ id: 'next-step', label: 'Back to the steps' })
    expect(whileAway(prState(ready), false).primary).toMatchObject({ label: 'Approve and merge' })
  })

  it('says in plain words that an ordering run was lost', () => {
    expect(prState({ ...quiet, order: null, orderFailed: { error: 'lost: the run ended without its answer reaching the app' } }).sub).toBe('The run ended without an answer')
  })

  it('a PR read line by line without an order can be approved', () => {
    expect(prState({ ...quiet, order: null, allViewed: true, hasSession: false })).toMatchObject({ id: 'in-review', sub: 'Every changed line viewed', primary: { id: 'approve-merge' } })
  })
})

describe('a PR whose parent merged but whose branch still holds the parent', () => {
  it('says the diff repeats the parent and offers the update before the review', () => {
    const state = prState({ ...quiet, parentMerged: { pr: 'Part 2', parent: 'Part 1', parentNumber: 1, base: 'master' } })
    expect(state.sub).toBe('Part 1 #1 is merged into master. This PR still shows the changes of Part 1. Update it to see only its own')
    expect(state.shape).toBe('stopped')
  })

  it('says so while the update runs, with nothing to press', () => {
    const state = prState({ ...quiet, parentMerged: { pr: 'Part 2', parent: 'Part 1', parentNumber: 1, base: 'master', restacking: true } })
    expect([state.label, state.shape, state.primary]).toEqual(['Claude updates this PR to master', 'moving', null])
    expect(state.sub).toContain('This PR still shows the changes of Part 1 until it ends')
  })
})

it('names a parent without a slice label once', () => {
  expect(prState({ ...quiet, parentMerged: { pr: '#2', parent: '#1', parentNumber: 1, base: 'master' } }).sub).toBe('#1 is merged into master. This PR still shows the changes of #1. Update it to see only its own')
})
