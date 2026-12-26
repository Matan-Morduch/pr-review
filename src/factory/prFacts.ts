import type { TimelineItem } from '../lib/timeline'
import { SESSION_IN_USE } from '../review/sendReview'
import { discussedAsks } from '../review/discussedAsk'
import { openAsks } from '../review/threads'
import { openCycle, type ReviewState } from '../review/types'
import { endOf } from './prOver'
import type { PrFacts } from './prState'
import { answersInPlace, runEnd, runName } from './runText'

interface RunSeen {
  id: string
  kind: string
  status: 'running' | 'done' | 'error'
  startedAt: string
  result: string | null
  events: { t: string }[]
}

export interface PrFactsInput {
  pr: { state: string; headSha: string; author: { login: string }; checks?: string | null; reviewDecision?: string | null; mine?: boolean }
  review: ReviewState
  run: RunSeen | null
  now: number
  seenRuns?: readonly string[]
  orderProgress?: string
  orderError?: string | null
  sessionInUse?: boolean
  merge: { state: 'queued' | 'merged' | 'stopped'; note: string } | null
  timeline: TimelineItem[] | null
  hubApproved?: boolean
  step: { at: number; of: number; viewed: number; stepViewed?: boolean } | null
  allViewed: boolean
  stepsOnScreen?: boolean
  openParent: number | null
  sessionWanted?: string | null
  next: number | null
  ending?: PrFacts['ending']
  demo?: PrFacts['demo']
  project?: string | null
  machineDown?: PrFacts['machineDown']
  updateStopped?: PrFacts['updateStopped']
  parentMerged?: PrFacts['parentMerged']
  preReview?: PrFacts['preReview']
  preview?: PrFacts['preview']
}

const CHECKS: Record<string, 'failed' | 'running' | 'passed'> = { SUCCESS: 'passed', PENDING: 'running', EXPECTED: 'running', FAILURE: 'failed', ERROR: 'failed' }

export const changeRequesters = (timeline: TimelineItem[] | null, author: string): string[] => {
  const latest = new Map<string, string>()
  for (const item of timeline ?? []) if (item.kind === 'review' && item.state !== 'COMMENTED' && item.author.login !== author) latest.set(item.author.login, item.state)
  return [...latest].filter(([, state]) => state === 'CHANGES_REQUESTED').map(([login]) => login)
}

export const unreadReplies = (state: ReviewState): PrFacts['replies'] => {
  const at = state.cycles.map((cycle) => cycle.finishedAt !== null).lastIndexOf(true)
  const cycle = state.cycles[at]
  if (!cycle || cycle.comments.length === 0 || cycle.repliesRead === true) return null
  // Cycles finished before this was recorded: unread only while nothing came after them.
  if (cycle.repliesRead === undefined && at !== state.cycles.length - 1) return null
  if (cycle.replies.length > 0 && cycle.replies.every((reply) => reply.status === 'question')) return null
  return { done: cycle.replies.filter((reply) => reply.status === 'done').length, total: cycle.comments.length }
}

export const withRepliesRead = (state: ReviewState): ReviewState => ({ ...state, cycles: state.cycles.map((cycle) => (cycle.finishedAt !== null && cycle.repliesRead !== true ? { ...cycle, repliesRead: true } : cycle)) })

export const prFactsOf = (input: PrFactsInput): PrFacts => {
  const { pr, review, run, merge } = input
  const cycle = openCycle(review)
  const busy = run?.status === 'running' ? run : null
  const ordering = busy?.kind === 'order'
  const queued = merge?.state === 'queued'
  const end = run && !input.seenRuns?.includes(run.id) ? runEnd(run.status, run.result) : 'ok'
  const own = run && !answersInPlace(run.kind) && !queued ? run : null
  const inUse = input.sessionInUse === true || (end === 'failed' && run?.kind === 'order' && SESSION_IN_USE.test(run.result ?? ''))
  const held = cycle?.held && cycle.comments.length > 0 && !busy ? { reason: cycle.held.reason, waitsFor: cycle.held.waitsFor ?? ('branch' as const) } : null
  const checks = CHECKS[pr.checks ?? '']
  const sections = cycle?.sections?.filter((section) => section.kind !== 'orientation') ?? null
  const orderEnd = own?.kind === 'order' && end === 'failed' ? (own.result ?? '') : input.orderError
  const approved = review.approval ? review.approval.sha === pr.headSha || input.hubApproved === true : false
  return {
    state: endOf(pr.state) ?? (merge?.state === 'merged' ? 'merged' : pr.state === 'draft' ? 'draft' : 'open'),
    mine: pr.mine !== false,
    author: pr.author.login,
    machineDown: input.machineDown ?? null,
    stoppedRun: own && end === 'stopped-by-restart' ? { what: runName(own.kind) } : null,
    failedRun: own && end === 'failed' && own.kind !== 'order' && !held ? { what: runName(own.kind), error: own.result ?? '', canRetry: own.kind === 'review' } : null,
    checks: checks ? { state: checks, beingFixed: checks === 'failed' && busy !== null && !ordering && !answersInPlace(busy.kind) } : null,
    preReview: input.preReview ?? null,
    preview: input.preview ?? null,
    merge: merge && merge.state !== 'merged' ? { state: merge.state, note: merge.note } : null,
    updateStopped: busy ? null : (input.updateStopped ?? null),
    parentMerged: input.parentMerged ? { ...input.parentMerged, restacking: busy?.kind === 'restack' } : null,
    // Once you approved it, how to read it no longer matters.
    orderFailed: !busy && !inUse && !sections && orderEnd && !approved && !queued ? { error: orderEnd } : null,
    questions: openAsks(review),
    questionsDiscussed: discussedAsks(review),
    replies: unreadReplies(review),
    teammateChanges: pr.reviewDecision === 'APPROVED' ? [] : changeRequesters(input.timeline, pr.author.login),
    approval: !review.approval ? 'none' : approved ? 'current' : 'changed',
    held,
    sessionBusy: inUse && !busy ? { what: 'This conversation is in use on its machine' } : null,
    working: busy && !ordering && !answersInPlace(busy.kind) ? { what: busy.kind === 'review' ? '' : runName(busy.kind), forMs: input.now - Date.parse(busy.startedAt), tools: busy.events.filter((event) => event.t === 'tool').length } : null,
    ordering: ordering ? { progress: input.orderProgress ?? '' } : null,
    hasSession: review.target !== null,
    sessionWanted: input.sessionWanted ?? null,
    order: sections && sections.length > 0 && input.step ? { step: input.step.at, steps: input.step.of, viewed: input.step.viewed, stepViewed: input.step.stepViewed === true, cycle: cycle?.number ?? 1 } : null,
    allViewed: input.allViewed,
    stepsOnScreen: input.stepsOnScreen === true,
    started: review.cycles.length > 0,
    requests: cycle?.comments.length ?? 0,
    openParent: input.openParent,
    needsApproval: pr.reviewDecision === 'REVIEW_REQUIRED',
    next: input.next,
    ending: input.ending ?? null,
    demo: input.demo ?? null,
    project: input.project ?? null,
  }
}
