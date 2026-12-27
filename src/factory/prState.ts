import { type DemoFact, type Ending, endingText, endOf } from './prOver'

export type StateShape = 'needs-you' | 'moving' | 'stopped' | 'done' | 'waiting'

export const SHAPE_MARK: Record<StateShape, string> = { 'needs-you': '●', moving: '◐', stopped: '■', done: '◆', waiting: '○' }

export const PR_STATE_ORDER = [
  'machine-down',
  'run-stopped',
  'run-failed',
  'checks-failed',
  'merge-stopped',
  'update-stopped',
  'parent-merged',
  'order-failed',
  'question',
  'replies',
  'teammate-changes',
  'changed',
  'held',
  'session-busy',
  'working',
  'ordering',
  'needs-session',
  'checks-running',
  'no-order',
  'ready-to-send',
  'in-review',
  'waiting-parent',
  'waiting-approval',
  'draft',
  'approved',
  'merging',
  'merged',
  'closed',
] as const
export type PrStateId = (typeof PR_STATE_ORDER)[number]

export type PrActionId =
  | 'check-machine'
  | 'move-machine'
  | 'resume-run'
  | 'retry-run'
  | 'open-log'
  | 'retry-checks'
  | 'retry-merge'
  | 'tell-claude'
  | 'stop-merging'
  | 'resolve-update'
  | 'show-conflict'
  | 'reorder'
  | 'answer'
  | 'read-replies'
  | 'open-requests'
  | 'review-changes'
  | 'approve-again'
  | 'check-hold'
  | 'send-anyway'
  | 'stop-waiting'
  | 'watch'
  | 'stop-run'
  | 'pick-session'
  | 'order'
  | 'send'
  | 'next-step'
  | 'approve-merge'
  | 'approve'
  | 'open-parent'
  | 'merge'
  | 'open-next'
  | 'open-project'
  | 'check-demo'
  | 'restack'
  | 'preview-test'
  | 'approve-test'
  | 'open-preview'
  | 'stop-pre-review'

export interface PrStateAction {
  id: PrActionId
  label: string
  hint?: string
  menu?: PrStateAction[]
}

export interface PrFacts {
  state: 'open' | 'draft' | 'merged' | 'closed'
  mine: boolean
  author?: string
  machineDown?: { name: string } | null
  stoppedRun?: { what: string } | null
  failedRun?: { what: string; error: string; canRetry: boolean } | null
  checks?: { state: 'failed' | 'running' | 'passed'; beingFixed?: boolean; passedOnRetry?: boolean } | null
  preReview?: 'running' | 'done' | null
  merge?: { state: 'queued' | 'stopped'; note: string } | null
  updateStopped?: { note: string; canShow?: boolean } | null
  // Its parent is merged, yet the branch still holds the parent's commits, so the diff repeats them.
  parentMerged?: { pr: string; parent: string; parentNumber: number; base: string; restacking?: boolean } | null
  orderFailed?: { error: string } | null
  questions: number
  questionsDiscussed?: number
  replies?: { done: number; total: number } | null
  teammateChanges?: string[]
  approval: 'none' | 'current' | 'changed'
  held?: { reason: string; waitsFor: 'branch' | 'session' } | null
  sessionBusy?: { what: string } | null
  working?: { what: string; forMs: number; tools: number } | null
  ordering?: { progress: string } | null
  hasSession: boolean
  // An action needed a session and the app could not pick one by itself: why.
  sessionWanted?: string | null
  order?: { step: number; steps: number; viewed: number; stepViewed?: boolean; cycle: number; newLines?: number | null } | null
  allViewed: boolean
  // The steps, or the files of a PR without steps, are what the page shows now.
  stepsOnScreen?: boolean
  started: boolean
  requests: number
  openParent?: number | null
  needsApproval?: boolean
  next?: number | null
  // Only for a PR that is merged or closed.
  ending?: Ending | null
  demo?: DemoFact | null
  project?: string | null
  // A mono frontend PR with a preview: approving tests it there instead of queueing the merge, which the results card holds.
  // tested: a test of this commit exists. passed: all of it is green.
  preview?: { tested: boolean; passed?: boolean } | null
}

export interface PrState {
  id: PrStateId
  label: string
  sub: string
  shape: StateShape
  primary: PrStateAction | null
  side: PrStateAction[]
  // What else is true, behind "2 more" of the strip.
  more: PrMore[]
}

export interface PrMore {
  id: string
  label: string
  sub: string
  shape: StateShape
  actions: PrStateAction[]
}

type Order = NonNullable<PrFacts['order']>
type Candidate = Omit<PrState, 'more'> & { noteOnly?: true }

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const minutes = (ms: number) => (ms < 60_000 ? `${Math.max(0, Math.floor(ms / 1000))} s` : `${Math.floor(ms / 60_000)} min`)
const firstLine = (text: string) => text.split('\n')[0].trim()
const questionWords = (open: number, discussed: number): { label: string; sub: string } => {
  if (discussed === open) return { label: open === 1 ? 'Question discussed, not answered' : `${open} questions discussed, not answered`, sub: 'You talked it through · the answer goes with Send review' }
  const waits = open === 1 ? 'Claude changed nothing for it and waits' : 'Claude changed nothing for them and waits'
  if (discussed === 0) return { label: 'Question from Claude', sub: open === 1 ? waits : `${open} questions · ${waits}` }
  return { label: 'Questions from Claude', sub: `${open - discussed} to answer · ${discussed} discussed, not sent · ${waits}` }
}

// Older entries of the order log start with "lost: ".
export const orderErrorText = (error: string) => (error.startsWith('lost: ') ? 'The run ended without an answer' : error)

const placeIn = ({ step, steps, viewed }: Order) => `Step ${step} of ${steps}${viewed > 0 ? ` · ${viewed} viewed` : ''}`
const nextStepOf = ({ stepViewed }: Order): PrStateAction => ({ id: 'next-step', label: stepViewed ? 'Next step' : 'Viewed, next step' })

const APPROVE_ONLY: PrStateAction = { id: 'approve', label: 'Approve only', hint: 'merge later' }
export const APPROVE_AND_MERGE: PrStateAction = { id: 'approve-merge', label: 'Approve and merge', hint: 'the app merges it when it can', menu: [APPROVE_ONLY] }
export const APPROVE_TEST_PREVIEW: PrStateAction = { id: 'approve-test', label: 'Approve · test on preview', hint: 'Approves this commit and tests it on its preview. It never merges.', menu: [APPROVE_ONLY] }
const TEST_ON_PREVIEW: PrStateAction = { id: 'preview-test', label: 'Test on preview', hint: 'Tests this commit on its preview. It never merges.' }
const OPEN_PREVIEW: PrStateAction = { id: 'open-preview', label: 'Open the preview test' }
const REORDER: PrStateAction = { id: 'reorder', label: 'Prepare again…' }
const ORDER_AGAIN: PrStateAction = { id: 'reorder', label: 'Prepare again…' }
const WATCH: PrStateAction = { id: 'watch', label: 'Watch' }
const STOP_MERGING: PrStateAction = { id: 'stop-merging', label: 'Stop merging', hint: 'Takes it out of the merge queue and keeps your approval' }

const finished = (facts: PrFacts): Candidate[] => {
  const end = facts.state === 'merged' ? 'merged' : 'closed'
  const project: PrStateAction[] = facts.project ? [{ id: 'open-project', label: 'Open the project', hint: facts.project }] : []
  const offDemo = end === 'merged' && (facts.demo?.state === 'blocked' || facts.demo?.state === 'gave-up')
  return [
    {
      id: end,
      label: end === 'merged' ? 'Merged' : 'Closed',
      sub: endingText(end, facts.ending, facts.demo),
      shape: 'done',
      primary: end === 'merged' && facts.next ? { id: 'open-next', label: `Next: #${facts.next}` } : null,
      side: [...(facts.working ? [WATCH] : []), ...(offDemo ? [{ id: 'check-demo' as const, label: 'Check demo again', hint: 'Looks again whether this merge is on demo' }] : []), ...project],
    },
  ]
}

const open = (facts: PrFacts): Candidate[] => {
  const found: Candidate[] = []
  const add = (when: unknown, candidate: () => Candidate) => {
    if (when) found.push(candidate())
  }
  const { machineDown, stoppedRun, failedRun, checks, merge, updateStopped, orderFailed, replies, held, sessionBusy, working, ordering, order } = facts
  const reviewers = facts.teammateChanges ?? []
  const queued = merge?.state === 'queued'
  const settled = facts.approval === 'current' || queued
  const requests = plural(facts.requests, 'request')
  const isTested = facts.preview?.tested === true && !facts.preview.passed
  const approve = facts.preview && !facts.preview.tested ? APPROVE_TEST_PREVIEW : isTested ? { ...APPROVE_ONLY, label: 'Approve', hint: 'Merge is in the Preview test tab' } : facts.mine ? APPROVE_AND_MERGE : { ...APPROVE_ONLY, label: 'Approve', hint: undefined }

  add(machineDown, () => ({
    id: 'machine-down',
    label: 'The machine does not answer',
    sub: `This work waits until ${machineDown?.name} is back · new work goes to other machines`,
    shape: 'stopped',
    primary: { id: 'check-machine', label: 'Check again' },
    side: [{ id: 'move-machine', label: 'Move to another machine…', hint: 'Moves what is on GitHub. Claude does again what was not pushed.' }],
  }))
  add(stoppedRun, () => ({
    id: 'run-stopped',
    label: 'Claude was stopped by a restart',
    sub: `${stoppedRun?.what} · goes on from where it stopped`,
    shape: 'stopped',
    primary: { id: 'resume-run', label: 'Continue' },
    side: [{ id: 'open-log', label: 'See what happened' }],
  }))
  add(failedRun, () => ({
    id: 'run-failed',
    label: 'Claude could not finish',
    sub: `${failedRun?.what} · ${firstLine(failedRun?.error ?? '').slice(0, 200)}`,
    shape: 'stopped',
    primary: failedRun?.canRetry ? { id: 'retry-run', label: 'Try again' } : { id: 'open-log', label: 'See what happened' },
    side: failedRun?.canRetry ? [{ id: 'open-log', label: 'See what happened' }] : [],
  }))
  add(checks?.state === 'failed' && !checks.beingFixed && !queued, () => ({
    id: 'checks-failed',
    label: 'Checks failed',
    sub: 'Try again lets Claude run them again and fix what this PR broke',
    shape: 'stopped',
    primary: { id: 'retry-checks', label: 'Try again' },
    side: [],
  }))
  add(merge?.state === 'stopped', () => ({
    id: 'merge-stopped',
    label: 'Merge stopped',
    sub: firstLine(merge?.note ?? ''),
    shape: 'stopped',
    primary: { id: 'retry-merge', label: 'Try again' },
    side: [{ id: 'tell-claude', label: 'Tell Claude how' }, STOP_MERGING],
  }))
  add(updateStopped, () => ({
    id: 'update-stopped',
    label: 'Update stopped · conflict',
    sub: updateStopped?.note ?? '',
    shape: 'stopped',
    primary: { id: 'resolve-update', label: 'Let Claude resolve it' },
    side: updateStopped?.canShow ? [{ id: 'show-conflict', label: 'Show the conflict' }] : [],
  }))
  add(facts.parentMerged, () => {
    const { parent, parentNumber, base, restacking } = facts.parentMerged as NonNullable<PrFacts['parentMerged']>
    const named = parent === `#${parentNumber}` ? parent : `${parent} #${parentNumber}`
    const noise = `This PR still shows the changes of ${parent}`
    return restacking
      ? { id: 'parent-merged', label: `Claude updates this PR to ${base}`, sub: `${named} is merged into ${base}. ${noise} until it ends`, shape: 'moving', primary: null, side: [{ id: 'watch', label: 'Watch' }] }
      : { id: 'parent-merged', label: 'Needs an update', sub: `${named} is merged into ${base}. ${noise}. Update it to see only its own`, shape: 'stopped', primary: { id: 'restack', label: `Update to ${base}` }, side: [] }
  })
  add(orderFailed, () => ({
    id: 'order-failed',
    label: 'The review could not be prepared',
    sub: orderErrorText(firstLine(orderFailed?.error ?? '')).slice(0, 200),
    shape: 'stopped',
    primary: ORDER_AGAIN,
    side: [{ id: 'open-log', label: 'See what happened' }],
  }))
  add(facts.questions > 0, () => ({
    id: 'question',
    ...questionWords(facts.questions, Math.min(facts.questionsDiscussed ?? 0, facts.questions)),
    shape: 'needs-you',
    primary: { id: 'answer', label: `Answer (${facts.questions})` },
    side: [],
  }))
  add(replies, () => ({
    id: 'replies',
    label: 'Replies to read',
    sub: `Claude did ${replies?.done} of ${replies?.total}`,
    shape: 'needs-you',
    primary: { id: 'read-replies', label: 'Read replies' },
    side: [],
  }))
  add(reviewers.length > 0, () => ({
    id: 'teammate-changes',
    label: 'Changes requested by a teammate',
    sub: `${reviewers.join(', ')} · blocks the merge`,
    shape: 'needs-you',
    primary: { id: 'open-requests', label: 'Open the requests' },
    side: [],
  }))
  add(facts.approval === 'changed', () => {
    const again: PrStateAction = { id: 'approve-again', label: 'Approve again' }
    const walk = facts.stepsOnScreen && order && !facts.allViewed ? order : null
    const isRead = facts.allViewed
    return {
      id: 'changed',
      label: 'Changed since approval',
      sub: [queued ? merge?.note : 'New commits landed after you approved', walk && placeIn(walk)].filter(Boolean).join(' · '),
      shape: 'needs-you',
      primary: walk ? nextStepOf(walk) : isRead ? (queued ? again : approve) : { id: 'review-changes', label: 'Review changes' },
      side: [...(isRead ? [] : [again]), ...(queued ? [STOP_MERGING] : [])],
    }
  })
  add(held?.waitsFor === 'branch', () => ({
    id: 'held',
    label: 'Waiting for the branch',
    sub: `${held?.reason} · ${requests} kept · sent by itself when it is free`,
    shape: 'waiting',
    primary: { id: 'check-hold', label: 'Check now' },
    side: [
      { id: 'send-anyway', label: 'Send anyway', hint: 'Claude still waits when somebody works in the folder of this PR' },
      { id: 'stop-waiting', label: 'Stop waiting', hint: 'Your requests stay; Send review works as usual' },
    ],
  }))
  add(sessionBusy || held?.waitsFor === 'session', () => ({
    id: 'session-busy',
    label: 'Claude is busy',
    sub: `${sessionBusy?.what ?? held?.reason} · ${held?.waitsFor === 'session' ? `${requests} sent by itself when it is free · ` : ''}Ask now still works`,
    shape: 'waiting',
    primary: null,
    side: [WATCH, ...(held?.waitsFor === 'session' ? [{ id: 'stop-waiting' as const, label: 'Stop waiting' }] : [])],
  }))
  add(working, () => ({
    id: 'working',
    label: 'Claude is working',
    sub: [working?.what, minutes(working?.forMs ?? 0), working?.tools ? plural(working.tools, 'action') : ''].filter(Boolean).join(' · '),
    shape: 'moving',
    primary: null,
    side: [WATCH],
  }))
  add(ordering, () => ({ id: 'ordering', label: 'Claude prepares the review', sub: ordering?.progress ?? '', shape: 'moving', primary: null, side: [{ id: 'stop-run', label: 'Stop' }] }))
  const checksRun = checks?.state === 'running'
  const preReviewRuns = facts.preReview === 'running'
  add((checksRun || preReviewRuns) && !facts.started && !settled, () => ({
    id: 'checks-running',
    label: checksRun && preReviewRuns ? 'Checks are running · Claude checks it first' : checksRun ? 'Checks are running' : 'Claude checks it first',
    sub: 'Ready to review when they are done',
    shape: 'moving',
    primary: null,
    side: preReviewRuns ? [{ id: 'stop-pre-review', label: 'Stop Claude’s check' }] : [],
    noteOnly: true,
  }))
  const reviewing = !settled && !working && !ordering
  add(!facts.hasSession && facts.sessionWanted, () => ({
    id: 'needs-session',
    label: 'Claude needs a place to work',
    sub: facts.sessionWanted ?? '',
    shape: 'needs-you',
    primary: { id: 'pick-session', label: 'Choose where Claude works' },
    side: [],
  }))
  // With requests waiting, the next move is sending them: an order made now would be out of date after Claude's turn.
  add(facts.mine && reviewing && facts.requests === 0 && !order && !facts.allViewed && !orderFailed, () => ({
    id: 'no-order',
    label: 'Not prepared yet',
    sub: 'Claude splits it into small steps for you',
    shape: 'waiting',
    primary: { id: 'order', label: 'Prepare the review' },
    side: [],
  }))
  add(facts.requests > 0 && !held && !working, () => ({
    id: 'ready-to-send',
    label: 'Ready to send',
    sub: requests,
    shape: 'needs-you',
    primary: { id: 'send', label: `Send review (${facts.requests})` },
    side: [order ? REORDER : { id: 'order', label: 'Prepare the review' }],
  }))
  add((order || facts.allViewed || !facts.mine) && !settled, () => {
    const cycle = order && order.cycle > 1 ? `Round ${order.cycle} · ` : ''
    const where = facts.allViewed
      ? order ? (order.steps === 1 ? 'The only step is viewed' : `All ${order.steps} steps viewed`) : 'Every changed line viewed'
      : order ? placeIn(order) : `${facts.author ?? 'A teammate'}’s PR`
    return {
      id: 'in-review',
      label: 'In review',
      sub: `${cycle}${where}${facts.requests > 0 ? ` · ${requests}` : ''}${facts.state === 'draft' ? ' · a draft until the app marks it ready' : ''}`,
      shape: 'needs-you',
      primary: facts.allViewed ? approve : order ? nextStepOf(order) : null,
      side: order ? [REORDER] : facts.mine || facts.allViewed ? [] : [{ id: 'order', label: 'Prepare the review' }],
    }
  })
  add(facts.openParent && !queued, () => ({
    id: 'waiting-parent',
    label: `Waits for #${facts.openParent}`,
    sub: facts.approval === 'current' ? `Approved · it merges after #${facts.openParent}` : 'You can already review it',
    shape: 'waiting',
    primary: { id: 'open-parent', label: `Open #${facts.openParent}` },
    side: facts.approval === 'current' && facts.mine && !facts.preview ? [{ id: 'merge', label: 'Merge when ready' }] : [],
  }))
  add(facts.needsApproval && facts.approval === 'current' && reviewers.length === 0, () => ({
    id: 'waiting-approval',
    label: 'Waits for a teammate’s approval',
    sub: 'Nothing for you to do',
    shape: 'waiting',
    primary: null,
    side: queued ? [STOP_MERGING] : [],
    noteOnly: true,
  }))
  add(facts.state === 'draft' && !queued, () => ({
    id: 'draft',
    label: 'Draft',
    sub: 'The app marks it ready before it merges',
    shape: 'waiting',
    primary: null,
    side: [],
    noteOnly: true,
  }))
  add(facts.approval === 'current' && !merge, () => ({
    id: 'approved',
    label: 'Approved',
    sub: facts.preview && !facts.preview.passed ? (facts.preview.tested ? 'Merge is in the Preview test tab' : 'Not tested on its preview yet') : facts.mine ? 'It does not merge yet' : '',
    shape: 'done',
    primary: facts.preview && !facts.preview.passed ? (facts.preview.tested ? OPEN_PREVIEW : TEST_ON_PREVIEW) : facts.mine ? { id: 'merge', label: 'Merge when ready' } : null,
    side: [],
  }))
  add(queued, () => ({ id: 'merging', label: 'Merging', sub: merge?.note ?? '', shape: 'moving', primary: null, side: [STOP_MERGING] }))
  return found
}

/** Every button of a state in one row: the first choice, its other ways, then the rest. */
export const actionsOf = ({ primary, side }: Pick<PrState, 'primary' | 'side'>): PrStateAction[] => [...(primary ? [{ ...primary, menu: undefined }, ...(primary.menu ?? [])] : []), ...side]
const moreOf = ({ id, label, sub, shape, primary, side }: Candidate): PrMore => ({ id, label, sub, shape, actions: actionsOf({ primary, side }) })

const EMPTY: Candidate = { id: 'in-review', label: 'In review', sub: '', shape: 'waiting', primary: null, side: [] }

export const prState = (facts: PrFacts): PrState => {
  const found = (endOf(facts.state) ? finished(facts) : open(facts)).sort((a, b) => PR_STATE_ORDER.indexOf(a.id) - PR_STATE_ORDER.indexOf(b.id))
  const [winner = EMPTY, ...others] = found
  // A state that is only a note has no button of its own, so the next true state keeps its button reachable.
  const lends = winner.noteOnly ? others.find((other) => !other.noteOnly) : undefined
  const { noteOnly: _noteOnly, ...shown } = winner
  const side = [...shown.side, ...(lends?.side ?? [])]
  const isOpen = endOf(facts.state) === null
  const has = (id: PrStateId) => found.some((other) => other.id === id)
  const fact = (id: string, label: string, shape: StateShape, sub = ''): PrMore => ({ id, label, sub, shape, actions: [] })
  // Being in review says nothing new beside another state, unless everything is read: then approving is one click away.
  const saysMore = ({ id }: Candidate) => (id === 'in-review' ? facts.allViewed : !(id === 'draft' && winner.id === 'in-review'))
  return {
    ...shown,
    primary: shown.primary ?? lends?.primary ?? null,
    side: side.filter((action, at) => side.findIndex((other) => other.id === action.id) === at),
    more: [
      ...others.filter(saysMore).map(moreOf),
      ...(!isOpen && facts.working ? [fact('still-working', 'Claude is still working', 'moving')] : []),
      ...(isOpen && facts.checks?.state === 'failed' && !has('checks-failed') ? [fact('checks', 'Checks failed', 'stopped', facts.checks.beingFixed ? 'Claude is working on this pull request now' : 'The merge queue looks after them')] : []),
      ...(isOpen && facts.checks?.state === 'running' && !has('checks-running') && winner.id !== 'merging' ? [fact('checks', 'Checks are running', 'moving')] : []),
      ...(isOpen && facts.checks?.state === 'passed' && facts.checks.passedOnRetry ? [fact('checks', 'Checks passed after a second try', 'done')] : []),
    ],
  }
}

const BACK_TO_STEPS = 'Back to the steps'

/** The bar holds the walk through the steps: where you are, and the button that goes on. The head of the step holds it only when the bar does not. */
export const walksInBar = (state: PrState | null): boolean => state?.primary?.id === 'next-step' && state.primary.label !== BACK_TO_STEPS

/** "Viewed, next step" marks lines as viewed, so it is only offered where those lines are on screen. */
export const whileAway = (state: PrState, stepsOnScreen: boolean): PrState =>
  state.primary?.id === 'next-step' && !stepsOnScreen ? { ...state, primary: { id: 'next-step', label: BACK_TO_STEPS, hint: 'Opens the step you were on. Marks nothing as viewed.' } } : state
