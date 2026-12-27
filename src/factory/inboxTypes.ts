import type { PreviewFact } from '../hub/autoPreview'
import type { HubPr, HubProject } from '../hub/hub'
import type { HerdrRow } from '../hub/herdrAgents'
import type { Improvement } from '../hub/improvements'
import type { Job } from '../hub/jobs'
import type { OrchestratorMessage } from '../hub/orchestrator'
import type { OpenQuestion } from '../hub/openQuestions'
import type { Wait } from '../hub/waits'
import type { AlertEntry, WorkItem } from '../work/work'
import type { Place, TicketFamily } from './projectOf'
import type { ReopenAsk } from './reopen'
import type { ReviewFact } from './reviewFact'
import type { WatchedTimer } from './watchdog'

export type InboxRule =
  | 'merge-stopped'
  | 'merge-waits'
  | 'question'
  | 'replies'
  | 'changed'
  | 'failed-step'
  | 'decision'
  | 'alert'
  | 'session'
  | 'proposal'
  | 'review'
  | 'failed-check'
  | 'update-stopped'
  | 'changes-requested'
  | 'wait-over'
  | 'reopened'
  | 'reopen-ask'
  | 'machine'
  | 'timer'
  | 'unreachable'
  | 'teammate-review'
  | 'teammate-comment'
  | 'make-a-rule'
  | 'new-bug'
  | 'tool-notes'
  | 'improvement'
  | 'fold-audit'
  | 'answer'
  | 'report'
  | 'next-step'

export type InboxBucket = 'blocked' | 'new'
export type InboxTone = 'you' | 'stopped' | 'moving'
export type InboxShape = '●' | '■' | '◐'

export const SHAPE: Record<InboxTone, InboxShape> = { you: '●', stopped: '■', moving: '◐' }

export interface InboxRequest {
  method: 'POST' | 'PUT' | 'DELETE'
  path: string
  body?: Record<string, unknown>
  textAt?: string[]
}

// Puts what the user typed into a request that has `textAt`, the path of the text inside the body.
export const withText = (request: InboxRequest, text: string): InboxRequest => {
  const put = (body: Record<string, unknown>, [key, ...rest]: string[]): Record<string, unknown> => ({ ...body, [key]: rest.length === 0 ? text : put((body[key] ?? {}) as Record<string, unknown>, rest) })
  return request.textAt ? { method: request.method, path: request.path, body: put(request.body ?? {}, request.textAt) } : request
}

// `open` goes to `href`; `request` sends `request` (and `href` is where to look afterwards); `answer` is an answer box: with a `request` it can be sent from the row (see `withText`), without one go to `href`.
export interface InboxAction {
  label: string
  kind: 'open' | 'request' | 'answer'
  href?: string
  request?: InboxRequest
}

export interface InboxRow {
  key: string
  item: string
  // The id of the project in `place`. Never a sub-ticket.
  project: string | null
  place: Place
  pr: { id: string; repo: string; number: number } | null
  rule: InboxRule
  bucket: InboxBucket
  what: string
  name: string
  title: string
  detail: string
  since: string | null
  blocks: number
  blocksText: string | null
  effort: string | null
  why: string
  tone: InboxTone
  shape: InboxShape
  primary: InboxAction
  secondary: InboxAction[]
  mutable: boolean
  // An alert from a channel you watch for escalations.
  escalation?: true
  signature: string
  replies: string | null
  deskKey: string | null
}

export interface SnoozedRow extends InboxRow {
  until: string | null
  untilWhat: 'time' | 'change' | 'replies'
}

export interface Inbox {
  blocked: InboxRow[]
  fresh: InboxRow[]
  later: { snoozed: SnoozedRow[]; muted: InboxRow[]; waiting: InboxRow[] }
  count: number
  // By project: how many other things wait on its rows, each counted once.
  holds: Record<string, number>
}

export interface InboxView extends Inbox {
  at: string
  loading: string[]
}

export interface InboxMark {
  at: string
  cleared?: string
  snoozed?: { until: string } | { change: string } | { replies: string }
}

export interface InboxMarks {
  marks: Record<string, InboxMark>
  muted: Record<string, string>
  deskCarried: boolean
}

export interface QueueFact {
  owner: string
  repo: string
  number: number
  title: string
  state: 'queued' | 'merged' | 'stopped'
  note: string
  needsYou: boolean
  queuedAt: string
  checkedAt: string | null
}

export type WorkFact = Pick<
  WorkItem,
  'id' | 'kind' | 'title' | 'ticket' | 'notes' | 'links' | 'stage' | 'step' | 'questions' | 'answers' | 'planDecisions' | 'ideaDecisions' | 'audits' | 'slices' | 'launch' | 'alert' | 'fix' | 'task' | 'archived' | 'createdAt' | 'updatedAt' | 'replySentAt' | 'machine'
> &
  Pick<Partial<WorkItem>, 'buildMarks' | 'sessions' | 'project'> & { machineName?: string; running: boolean; teamRunning: boolean }

export interface BugFact {
  ticket: string
  project: string
  title: string
  firstSeenAt: string | null
  isNew: boolean
  auto: boolean
  held: boolean
  prs: number[]
}

export interface TeamReviewFact {
  repo: string
  number: number
  title: string
  author: string
  at: string
  lines: number
}

export interface TeamWordFact {
  repo: string
  number: number
  by: string
  text: string
  at: string
}

export interface VpnDownFact {
  id: string
  name: string
  since: string
}

export interface MachineFact {
  id: string
  name: string
  state: 'ok' | 'login' | 'rebooting' | 'unreachable'
  detail: string
  since: string | null
  waiting: number
}

export interface SourceFact {
  source: string
  detail: string
  since: string | null
  retry?: InboxAction
}

// The parts below have no source yet. The step that builds each one only has to fill its field.
export interface ProposalFact {
  id: string
  item: string
  project: string | null
  title: string
  detail: string
  policy: string
  at: string
  blocks?: number
  yes: InboxAction
  no?: InboxAction
  // Yes, and by itself from now on in this project.
  always?: InboxAction
  // The ways out of a failed check on demo. They belong on that check's own row.
  afterCheck?: { subject: string; ways: InboxAction[] }
}

export interface FoldAuditFact {
  repo: string
  number: number
  step: string
  at: string
  check: InboxAction
}

export interface RuleProposalFact {
  id: string
  wish: string
  times: number
  prs: number[]
  at: string
  yes: InboxAction
  no: InboxAction
}

export interface ReopenedFact {
  ticket: string
  title: string
  by: string
  // False for a finding of the check in production, or when the bug itself is closed.
  isBug: boolean
  detail: string
  at: string
}

export interface PrRunFact {
  repo: string
  number: number
  what: string
  error: string
  // The machine or the app restarted: the session is still there and can go on.
  byRestart: boolean
  at: string | null
}

export interface UpdateStoppedFact {
  repo: string
  number: number
  reason: string
  at: string
  resolve: InboxAction
}

export interface PreReviewFact {
  checks: 'green' | 'running' | 'failed'
  review: 'passed' | 'running' | 'failed' | 'skipped'
  note?: string
  unreadLines?: number
}

export interface NextStepFact {
  item: string
  aliases: readonly string[]
  project: string | null
  title: string
  what: string
  detail: string
  at: string | null
}

export interface InboxFacts {
  now: string
  projects: readonly HubProject[]
  loosePrs: readonly HubPr[]
  prSince: Readonly<Record<string, string>>
  reviews: Readonly<Record<string, ReviewFact>>
  busyPrs: ReadonlySet<string>
  queue: readonly QueueFact[]
  work: readonly WorkFact[]
  jobs: readonly Job[]
  bugs: readonly BugFact[]
  alerts: readonly AlertEntry[]
  improvements: Readonly<Record<string, readonly Improvement[]>>
  conversations: readonly { ticket: string; running: boolean; messages: readonly OrchestratorMessage[]; questions?: readonly OpenQuestion[] }[]
  waits: readonly Wait[]
  sessions: readonly (HerdrRow & { machineName: string })[]
  reviewRequests: readonly TeamReviewFact[]
  changesRequested: readonly TeamWordFact[]
  comments: readonly TeamWordFact[]
  toolNotes: readonly { text: string; createdAt: string }[]
  machines: readonly MachineFact[]
  // Machines that check their VPN and cannot reach the address now.
  vpnDown?: readonly VpnDownFact[]
  timers: readonly WatchedTimer[]
  unreachable: readonly SourceFact[]
  marks: InboxMarks
  proposals?: readonly ProposalFact[]
  foldAudit?: FoldAuditFact | null
  ruleProposals?: readonly RuleProposalFact[]
  reopened?: readonly ReopenedFact[]
  // Closed features on which something was found, and the bugs you left them closed for.
  reopenAsks?: readonly ReopenAsk[]
  ignoredBugs?: readonly string[]
  updatesStopped?: readonly UpdateStoppedFact[]
  failedRuns?: readonly PrRunFact[]
  preReview?: Readonly<Record<string, PreReviewFact>>
  previewTests?: Readonly<Record<string, PreviewFact>>
  families?: Readonly<Record<string, TicketFamily>>
  prTickets?: Readonly<Record<string, string>>
  // Ids and aliases of the items you closed, archived or finished: what is left of them is not yours any more.
  doneItems?: readonly string[]
  nextSteps?: readonly NextStepFact[]
}

export const NO_MARKS: InboxMarks = { marks: {}, muted: {}, deskCarried: false }

export const noFacts = (now: string): InboxFacts => ({
  now,
  projects: [],
  loosePrs: [],
  prSince: {},
  reviews: {},
  busyPrs: new Set(),
  queue: [],
  work: [],
  jobs: [],
  bugs: [],
  alerts: [],
  improvements: {},
  conversations: [],
  waits: [],
  sessions: [],
  reviewRequests: [],
  changesRequested: [],
  comments: [],
  toolNotes: [],
  machines: [],
  timers: [],
  unreachable: [],
  marks: NO_MARKS,
})
