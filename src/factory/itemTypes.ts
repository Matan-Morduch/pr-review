import type { TerminalQuestion } from '../hub/terminals'
import type { PrStatus } from '../hub/hub'
import type { OpenQuestion } from '../hub/openQuestions'
import type { DemoCheck, VerifySkip } from './featureCheck'
import type { PlaceAsk } from './place'

export const STAGES = ['understand', 'decide', 'plan', 'build', 'review', 'ship', 'verify', 'close'] as const
export type Stage = (typeof STAGES)[number]
export type ChildStage = Stage | 'done'
export const STAGE_LABEL: Record<Stage, string> = { understand: 'Understand', decide: 'Decide', plan: 'Plan', build: 'Build', review: 'Review', ship: 'Ship', verify: 'Verify', close: 'Close' }

export type Who = 'you' | 'app' | 'others' | 'nobody'
export type ItemTone = 'you' | 'moving' | 'stopped' | 'done' | 'waiting'
export type WorkKindName = 'feature' | 'bug' | 'task' | 'idea'

// What a button does. `open` follows href; the others name a handler of the item page, which any other page reaches by opening the item.
export type ActionName =
  | 'open'
  | 'context'
  | 'start'
  | 'answer'
  | 'send-answers'
  | 'build'
  | 'review-plan'
  | 'approve-build'
  | 'continue'
  | 'update-stack'
  | 'run-menu'
  | 'report'
  | 'fix'
  | 'fix-again'
  | 'revert'
  | 'hand-over'
  | 'not-a-bug'
  | 'check'
  | 'end-hold'
  | 'skip-check'
  | 'close'
  | 'approve-plan'
  | 'go-on'
  | 'run-as-you'
  | 'choose'
  | 'cards'
  | 'read-design'
  | 'sync-spec'
  | 'keep-spec'
  | 'draft-ticket'
  | 'to-idea'
  | 'review-draft'
  | 'watch'
  | 'retry'
  | 'reply'
  | 'look-into'
  | 'ticket'
  | 'question'
  | 'e2e-start'
  | 'release'
  | 'terminal'
  | 'start-session'

export interface ItemAction {
  label: string
  do: ActionName
  href?: string
  data?: Record<string, string>
}

export interface NextMove {
  who: Who
  tone: ItemTone
  // Complete sentence, the same words on every page: "Next: you, review S3 #412 · blocks 4".
  text: string
  sub: string
  action: ItemAction | null
  more: ItemAction[]
}

// 0 blocks other work until you act, 1 should not wait, 2 whenever you like.
export type Urgency = 0 | 1 | 2

export interface Candidate {
  who: Who
  stage: ChildStage
  urgency: Urgency
  // The words after "Next: you," or "Next by itself:".
  what: string
  person?: string
  sub?: string
  blocks?: number
  position?: number
  at?: string | null
  tone?: ItemTone
  action?: ItemAction | null
  more?: ItemAction[]
  // The row under Waiting on you that says the same: a bug or request by its id, or the bugs and questions of the last test.
  row?: { child: string } | { report: true }
}

// One line of Waiting on you, in the order of the Next card, which is the first of them.
export type TodoRow = { child: string } | { report: true } | { title: string; detail: string; tone: ItemTone; action: ItemAction | null }

export interface TrackStep {
  stage: Stage
  label: string
  state: 'passed' | 'current' | 'todo' | 'skipped'
  // Why a stage was skipped, for its tooltip.
  note?: string
}

export type RowFilter = 'you' | 'claude' | 'merging' | 'merged' | 'waiting'
export const ROW_FILTERS: Record<RowFilter, string> = { you: 'Needs you', claude: 'Claude', merging: 'Merging', merged: 'Merged', waiting: 'Waiting' }

export interface StackRow {
  id: string
  kind: 'pr' | 'slice'
  label: string
  title: string
  fullTitle?: string
  mergedAt?: string | null
  checked?: boolean
  repo: string | null
  number: number | null
  parent: number | null
  depth: number
  stage: ChildStage
  status: PrStatus | 'slice'
  statusText: string
  tone: ItemTone
  filter: RowFilter
  detail: string
  behind: boolean
  draft: boolean
  additions: number
  deletions: number
  blocks: number
  tickets: string[]
  action: ItemAction | null
  // Beside the action: the other way to do it.
  more?: ItemAction[]
  href: string | null
  machine?: string
  // Added in the chat after the plan was split.
  added?: boolean
  // The session in which Claude stopped or asks; `machine` is the name you see, `at` its id.
  terminal?: { name: string; machine: string; questions: TerminalQuestion[]; askId: string | null; at: string }
}

export interface ChildItem {
  id: string
  kind: 'bug' | 'task'
  title: string
  ticket: string | null
  stage: ChildStage
  tone: ItemTone
  next: string
  isNew: boolean
}

// A pull request of a bug. The author is there only for a teammate's.
export interface BugPr {
  number: number
  title: string
  href: string
  state: 'open' | 'closed' | 'merged'
  author: string | null
}

export interface TicketRow {
  id: string
  title: string
  state: string
  stateType: string
  url: string
  bug: boolean
}

export interface BarSegment {
  tone: ItemTone
  count: number
}

export type ItemGroup = 'active' | 'waiting' | 'finished' | 'archived'

export interface WorkItemView {
  id: string
  aliases: string[]
  kind: WorkKindName
  title: string
  ticket: string | null
  ticketState: string | null
  ticketUrl: string | null
  project: string | null
  alsoUnder: string[]
  workId: string | null
  machine: string | null
  source: string | null
  // An alert from a channel you watch for escalations.
  escalation?: true
  stage: ChildStage
  track: TrackStep[]
  next: NextMove
  bar: BarSegment[]
  prCount: number
  group: ItemGroup
  waitingOn: string[]
  auto: boolean | null
  hold: string | null
  updatedAt: string | null
  error: string | null
}

export interface ItemDetail extends WorkItemView {
  place: PlaceAsk | null
  rows: StackRow[]
  independent: string[][]
  behind: { plan: { label: string; number: number; onto: string; merged: boolean; parent?: string }[]; repo: string } | null
  // Pull requests of the project that fix its bugs. They belong to the bugs, so the stack leaves them out.
  fixPrs: number
  children: ChildItem[]
  todo: TodoRow[]
  tickets: TicketRow[]
  prs: BugPr[]
  people: { assignee: string | null; creator: string | null } | null
  waitingReviews: number
  // Open questions of the lead about this item; on a project page, every one of the project.
  questions: OpenQuestion[]
  // A feature's check on demo once all its PRs are merged: the setting, Claude's suggestion and a skip of Verify.
  demoCheck: (DemoCheck & { skipped: VerifySkip | null }) | null
}
