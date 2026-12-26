import type { Approval } from '../hub/hub'
import type { AfterReview } from './afterReview'

export interface SectionRange {
  path: string
  start?: number
  end?: number
}

export const SECTION_KINDS = ['code', 'orientation', 'approval'] as const
export type SectionKind = (typeof SECTION_KINDS)[number]

export const STEP_TAGS = ['logic', 'plumbing', 'mechanical'] as const
export type StepTag = (typeof STEP_TAGS)[number]
export const toStepTag = (value: unknown): StepTag | undefined => STEP_TAGS.find((tag) => tag === value)

export interface FieldNote {
  name: string
  purpose: string
  setIn: string[]
  readIn: string[]
}

export const FIELDS_KIND = 'fields:'

export interface SectionPlan {
  id: string
  parent: string | null
  title: string
  calledBy: string[]
  kind: SectionKind
  defines: string[]
  why: string
  ranges: SectionRange[]
  context?: SectionRange[]
  tag?: StepTag
}

export interface Section {
  id: string
  parentId: string | null
  title: string
  calledBy?: string[]
  kind?: SectionKind
  defines?: string[]
  previewKeys?: Record<string, string[]>
  context?: SectionRange[]
  tag?: StepTag
  why: string
  changedSinceLastCycle: boolean
  keys: Record<string, string[]>
}

export interface ReviewComment {
  id: number
  sectionId: string | null
  path: string | null
  lineKey: string | null
  lineLabel: string
  excerpt: string
  text: string
  createdAt: string
  replyTo?: number
}

export const REPLY_STATUSES = ['done', 'partly', 'not-done', 'answered', 'question'] as const
export type ReplyStatus = (typeof REPLY_STATUSES)[number]

export interface CommentReply {
  id: number
  status: ReplyStatus
  text: string
}

export interface ReviewCycle {
  number: number
  headSha: string
  startedAt: string
  sections: Section[] | null
  lineKeys: Record<string, string[]>
  comments: ReviewComment[]
  sentAt: string | null
  finishedAt: string | null
  summary: string | null
  replies: CommentReply[]
  explanations?: Record<string, string>
  fieldNotes?: Record<string, FieldNote[]>
  held?: ReviewHold | null
  carried?: boolean
  repliesRead?: boolean
  before?: OrderBefore
  orderUndoneAt?: string
  // Autopilot opened this cycle to order it before you looked.
  preparedBy?: 'app'
}

export type OrderBefore = { sections: Section[]; lineKeys: Record<string, string[]>; headSha: string }

export interface ReviewHold {
  reason: string
  since: string
  by: 'check' | 'claude'
  writtenAt?: string
  waitsFor?: 'branch' | 'session'
  checkedAt?: string
  forRun?: string
  after?: AfterReview
}

export const EXPLAIN_KIND = 'explain:'

export const explainKey = (sectionId: string, path: string) => `${sectionId}:${path}`

export interface OrderEntry {
  id: string
  pr: string
  cycle: number
  reason: string
  typesFirst: boolean
  headSha: string
  sessionId: string
  pendingFiles: number
  pendingLines: number
  startedAt: string
  status: 'running' | 'done' | 'error'
  finishedAt?: string
  durationMs?: number
  sections?: number
  unsortedLines?: number
  toolCalls?: number
  error?: string
  // The hash of the rules text this run was sent (data/order-rules-sent/<hash>.md).
  rules?: string
}

export interface Suggestion {
  text: string
  added?: boolean
}

export interface ChatMessage {
  role: 'me' | 'claude'
  text: string
  at: string
  side?: boolean
  stopped?: boolean
  suggests?: Suggestion[]
}

export interface QuestionThread {
  id: number
  path: string
  lineKey: string
  lineLabel: string
  excerpt: string
  sectionId?: string
  messages: ChatMessage[]
}

export interface ToolNote {
  id: number
  cycle: number
  sectionId: string
  sectionTitle: string
  step: number
  of: number
  text: string
  createdAt: string
}

export const ASK_KIND = 'ask:'
export const REPLY_KIND = 'reply:'

export interface ReviewTarget {
  cwd: string
  worktree: string
  sessionId: string
  started: boolean
}

export interface ReviewState {
  target: ReviewTarget | null
  cycles: ReviewCycle[]
  chat: ChatMessage[]
  questions: QuestionThread[]
  commentChats?: Record<string, ChatMessage[]>
  toolNotes?: ToolNote[]
  approval?: Approval | null
  nextCommentId: number
  handledRuns: string[]
  revision?: number
  asksForSession?: boolean
}

export const emptyReview = (): ReviewState => ({
  target: null,
  cycles: [],
  chat: [],
  questions: [],
  nextCommentId: 1,
  handledRuns: [],
})

export const openCycle = (state: ReviewState): ReviewCycle | null => {
  const last = state.cycles[state.cycles.length - 1]
  return last && last.sentAt === null ? last : null
}
