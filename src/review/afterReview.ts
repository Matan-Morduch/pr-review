import type { ParsedDiff } from '../lib/diff'
import type { ViewedState } from '../lib/viewed'
import { keptOrder, mergePlacement, placeUnsorted } from './orderCheck'
import { parseReviewResult } from './prompts'
import { SESSION_IN_USE } from './sendReview'
import { orderBefore } from './orderUndo'
import { assignSections, parsePlan, snapshotKeys } from './sections'
import { openCycle, type ReviewCycle, type ReviewState, type Section, type SectionPlan } from './types'

export interface AfterReview {
  headSha: string
  typesFirst: boolean
  stackedBranches: string[]
}

export const isAfterReview = (value: unknown): value is AfterReview => {
  if (typeof value !== 'object' || value === null) return false
  const after = value as Record<string, unknown>
  return (
    typeof after.headSha === 'string' &&
    typeof after.typesFirst === 'boolean' &&
    Array.isArray(after.stackedBranches) &&
    after.stackedBranches.every((branch) => typeof branch === 'string')
  )
}

const carriedOrder = (state: ReviewState, headSha: string): Pick<ReviewCycle, 'sections' | 'lineKeys' | 'explanations' | 'fieldNotes' | 'carried'> => {
  const last = state.cycles[state.cycles.length - 1]
  if (!last?.sections || last.headSha !== headSha) return { sections: null, lineKeys: {} }
  return {
    sections: last.sections.map((section) => ({ ...section, changedSinceLastCycle: false })),
    lineKeys: last.lineKeys,
    carried: true,
    ...(last.explanations ? { explanations: last.explanations } : {}),
    ...(last.fieldNotes ? { fieldNotes: last.fieldNotes } : {}),
  }
}

// You can write requests for the next cycle while Claude works on this one, so the cycle in flight is not always the last.
const inFlight = (state: ReviewState): number => state.cycles.map((cycle) => cycle.sentAt !== null && cycle.finishedAt === null).lastIndexOf(true)

const mapCycleAt = (state: ReviewState, at: number, change: (cycle: ReviewCycle) => ReviewCycle): ReviewState => ({ ...state, cycles: state.cycles.map((cycle, position) => (position === at ? change(cycle) : cycle)) })

// The cycle goes back to unsent; requests written meanwhile join it, so there is one open cycle again.
const reopened = (state: ReviewState, at: number, change: (cycle: ReviewCycle) => ReviewCycle): ReviewState => ({
  ...state,
  cycles: state.cycles.slice(0, at + 1).map((cycle, position) => (position === at ? change({ ...cycle, sentAt: null, comments: [...cycle.comments, ...state.cycles.slice(at + 1).flatMap((later) => later.comments)] }) : cycle)),
})

const newCycle = (state: ReviewState, headSha: string): ReviewCycle => ({
  number: state.cycles.length + 1,
  headSha,
  startedAt: new Date().toISOString(),
  ...carriedOrder(state, headSha),
  comments: [],
  sentAt: null,
  finishedAt: null,
  summary: null,
  replies: [],
})

export const withOpenCycle = (state: ReviewState, headSha: string): ReviewState =>
  openCycle(state) ? state : { ...state, cycles: [...state.cycles, newCycle(state, headSha)] }

// After a push the steps stay, with what you have not read in them, so only the new lines need a place.
export const withStepsKept = (state: ReviewState): ReviewState => {
  const open = openCycle(state)
  const last = state.cycles[state.cycles.length - 2]
  if (!open || open.sections || !last?.sections) return state
  return mapOpenCycle(state, (cycle) => ({ ...cycle, sections: last.sections, lineKeys: last.lineKeys, headSha: last.headSha }))
}

export const mapOpenCycle = (state: ReviewState, change: (cycle: ReviewCycle) => ReviewCycle): ReviewState => ({
  ...state,
  cycles: state.cycles.map((cycle, position) => (position === state.cycles.length - 1 ? change(cycle) : cycle)),
})

// Only a request still waiting for Send review can go: a sent one is part of what Claude was asked.
export const withoutRequest = (state: ReviewState, id: number): ReviewState =>
  openCycle(state)?.comments.some((comment) => comment.id === id)
    ? mapOpenCycle(state, (cycle) => ({ ...cycle, comments: cycle.comments.filter((comment) => comment.id !== id) }))
    : state

export const withRunHandled = (state: ReviewState, runId: string, succeeded: boolean): ReviewState => ({
  ...state,
  handledRuns: [...state.handledRuns.slice(-20), runId],
  target: state.target && succeeded ? { ...state.target, started: true } : state.target,
})

export interface FinishedReview {
  state: ReviewState
  outcome: 'blocked' | 'finished'
  parseError: string | null
}

export const finishReview = (
  state: ReviewState,
  runId: string,
  result: string,
  finishedAt: string,
  lineKeysNow: () => Record<string, string[]>,
): FinishedReview => {
  let parsed: ReturnType<typeof parseReviewResult> = { summary: result, replies: [], blocked: null }
  let parseError: string | null = null
  try {
    parsed = parseReviewResult(result)
  } catch (failure) {
    parseError = failure instanceof Error ? failure.message : String(failure)
  }
  const handled = withRunHandled(state, runId, true)
  const at = inFlight(handled) === -1 ? handled.cycles.length - 1 : inFlight(handled)
  if (parsed.blocked !== null) {
    const reason = parsed.blocked
    return {
      outcome: 'blocked',
      parseError,
      state: reopened(handled, at, (cycle) => ({
        ...cycle,
        held: { ...cycle.held, reason, since: cycle.held?.since ?? finishedAt, by: 'claude' as const, waitsFor: 'branch' as const },
      })),
    }
  }
  return {
    outcome: 'finished',
    parseError,
    state: mapCycleAt(handled, at, (cycle) => ({
      ...cycle,
      finishedAt,
      summary: parsed.summary,
      replies: parsed.replies,
      repliesRead: false,
      lineKeys: Object.keys(cycle.lineKeys).length > 0 ? cycle.lineKeys : lineKeysNow(),
    })),
  }
}

export const failReview = (state: ReviewState, runId: string, result: string, failedAt: string): ReviewState => {
  const handled = withRunHandled(state, runId, false)
  const at = inFlight(handled)
  if (at === -1) return handled
  const inUse = SESSION_IN_USE.test(result)
  return reopened(handled, at, (cycle) => ({
    ...cycle,
    ...(inUse ? { held: { ...cycle.held, reason: 'Claude’s conversation is in use on its machine', since: cycle.held?.since ?? failedAt, by: 'check' as const, waitsFor: 'session' as const } } : {}),
  }))
}

export type OrderDecision = { start: true } | { start: false; why: string }

export const orderAfterReview = (state: ReviewState, headNow: string, headAtSend: string, asks: number, pendingFiles: number): OrderDecision => {
  if (headNow === headAtSend) return { start: false, why: 'no new commits' }
  if (asks > 0) return { start: false, why: `Claude asks ${asks} question${asks === 1 ? '' : 's'}` }
  if (pendingFiles === 0) return { start: false, why: 'every changed line is viewed' }
  const open = openCycle(state)
  if (open?.sections && open.headSha === headNow) return { start: false, why: 'this commit already has an order' }
  return { start: true }
}

export const withStepIds = (state: ReviewState, cycle: ReviewCycle, renamed: ReadonlyMap<string, string>): { cycle: ReviewCycle; toolNotes: ReviewState['toolNotes'] } => {
  const idOf = (id: string) => renamed.get(id) ?? id
  const rekey = <T,>(record: Record<string, T> | undefined, keyOf: (key: string) => string) =>
    record ? Object.fromEntries(Object.entries(record).map(([key, value]) => [keyOf(key), value])) : undefined
  const explanations = rekey(cycle.explanations, (key) => {
    const cut = key.indexOf(':')
    return cut === -1 ? key : `${idOf(key.slice(0, cut))}${key.slice(cut)}`
  })
  const fieldNotes = rekey(cycle.fieldNotes, idOf)
  return {
    cycle: {
      ...cycle,
      comments: cycle.comments.map((comment) => (comment.sectionId === null ? comment : { ...comment, sectionId: idOf(comment.sectionId) })),
      ...(explanations ? { explanations } : {}),
      ...(fieldNotes ? { fieldNotes } : {}),
    },
    toolNotes: state.toolNotes?.map((note) => (note.cycle === cycle.number ? { ...note, sectionId: idOf(note.sectionId) } : note)),
  }
}

export const keysOfCycle = (cycle: ReviewCycle | undefined) => (cycle && Object.keys(cycle.lineKeys).length > 0 ? cycle.lineKeys : null)

export interface AppliedOrder {
  state: ReviewState
  sections: Section[]
  plans: SectionPlan[]
  placed: number
}

export const applyOrderAnswer = (
  state: ReviewState,
  runId: string,
  answer: string,
  placing: boolean,
  diffs: ReadonlyMap<string, ParsedDiff>,
  viewed: ViewedState,
  headSha: string,
  // 'auto': keep what it replaces, for Undo. 'repair': the second pass of an order, so what was kept stays.
  by: 'auto' | 'repair' | 'you' = 'you',
): AppliedOrder | null => {
  const open = state.cycles[state.cycles.length - 1]
  if (!open || open.sentAt) return null
  const previous = keysOfCycle(state.cycles[state.cycles.length - 2])
  const kept = placing && open.sections ? keptOrder(open.sections, diffs, viewed, open.lineKeys).plans : null
  const plans = kept ? mergePlacement(kept, answer) : parsePlan(answer)
  const { sections, placed } = placeUnsorted(assignSections(plans, diffs, viewed, previous), diffs)
  const keptIds = new Set((kept ?? []).map((plan) => plan.id))
  const renamed = new Map(plans.flatMap((plan, position) => (keptIds.has(plan.id) ? [[plan.id, `s${position + 1}`] as const] : [])))
  const handled = withRunHandled(state, runId, true)
  const moved = withStepIds(handled, open, renamed)
  return {
    state: {
      ...mapOpenCycle(handled, () => ({ ...moved.cycle, sections, carried: false, lineKeys: snapshotKeys(diffs), headSha, before: by === 'auto' ? orderBefore(state) : by === 'repair' ? moved.cycle.before : undefined })),
      ...(moved.toolNotes ? { toolNotes: moved.toolNotes } : {}),
    },
    sections,
    plans,
    placed,
  }
}
