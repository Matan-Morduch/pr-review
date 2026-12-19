import type { AfterReview } from './afterReview'
import { type PrContext, reviewPrompt } from './prompts'
import { buildThreads, transcriptOf } from './threads'
import { openCycle, type ReviewHold, type ReviewState } from './types'

export const SESSION_IN_USE = /Session ID \S+ is already in use/

export const reviewRequestPrompt = (state: ReviewState, pr: PrContext, rules: string, ownChanges = 0): string | null => {
  const cycle = openCycle(state)
  if (!cycle || cycle.comments.length === 0) return null
  const threads = buildThreads(state)
  const earlier = Object.fromEntries(
    cycle.comments.flatMap((comment) => {
      const thread = comment.replyTo === undefined ? undefined : threads.find((candidate) => candidate.id === comment.replyTo)
      return thread ? [[comment.id, transcriptOf(thread)] as const] : []
    }),
  )
  return reviewPrompt(pr, cycle.comments, cycle.number, rules, earlier, cycle.held ? { reason: cycle.held.reason, writtenAt: cycle.held.writtenAt ?? cycle.headSha } : null, ownChanges)
}

export const waitingReview = (state: ReviewState): { hold: ReviewHold; after: AfterReview | null } | null => {
  const cycle = openCycle(state)
  if (!cycle?.held || cycle.comments.length === 0 || !state.target) return null
  return { hold: cycle.held, after: cycle.held.after ?? null }
}
