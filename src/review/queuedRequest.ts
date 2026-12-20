import { mapOpenCycle, withOpenCycle } from './afterReview'
import { emptyReview, openCycle, type ReviewState } from './types'

// A request written by the app for you: it waits in the open cycle and goes out with your next Send review.
export const withQueuedRequest = (before: Partial<ReviewState> | null, headSha: string, text: string, lineLabel: string, now: string): ReviewState => {
  const state = withOpenCycle({ ...emptyReview(), ...before }, headSha)
  if (openCycle(state)?.comments.some((comment) => comment.text === text)) return state
  const id = state.nextCommentId
  return { ...mapOpenCycle(state, (cycle) => ({ ...cycle, comments: [...cycle.comments, { id, sectionId: null, path: null, lineKey: null, lineLabel, excerpt: '', text, createdAt: now }] })), nextCommentId: id + 1 }
}
