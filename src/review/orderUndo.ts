import { extractPlaced } from './orderCheck'
import { openAsks } from './threads'
import { openCycle, type OrderBefore, type ReviewState } from './types'

// What an automatic order replaces: the steps of this cycle, or of the cycle before when this one had none yet.
export const orderBefore = (state: ReviewState): OrderBefore | undefined => {
  const open = openCycle(state)
  const source = open?.sections ? open : state.cycles.findLast((cycle) => cycle.sections !== null)
  return source?.sections ? { sections: source.sections, lineKeys: source.lineKeys, headSha: source.headSha } : undefined
}

export const withOrderUndone = (state: ReviewState, cycleNumber: number): ReviewState | string => {
  const open = openCycle(state)
  if (!open || open.number !== cycleNumber) return 'That review cycle was sent already'
  const { before } = open
  if (!before) return 'The order was changed again since'
  const known = new Set(before.sections.map((section) => section.id))
  const restored = { ...open, ...before, before: undefined, carried: false, orderUndoneAt: open.headSha, comments: open.comments.map((comment) => (comment.sectionId === null || known.has(comment.sectionId) ? comment : { ...comment, sectionId: null })) }
  return { ...state, cycles: [...state.cycles.slice(0, -1), restored] }
}

export type PlaceDecision = { place: true } | { place: false; why: string }

// Commits landed under an order that is still being read: only the new lines need a place.
export const mayPlace = (state: ReviewState, headSha: string): PlaceDecision => {
  const open = openCycle(state)
  const no = (why: string): PlaceDecision => ({ place: false, why })
  if (!open?.sections) return no('no order')
  if (open.headSha === headSha) return no('up to date')
  if (open.orderUndoneAt === headSha) return no('you undid it for this commit')
  if (!state.target) return no('no Claude session')
  if (openAsks(state) > 0) return no('Claude waits for your answer')
  return { place: true }
}

export const placedText = (answer: string): string => {
  const lines = extractPlaced(answer)
  return `${lines} new line${lines === 1 ? '' : 's'} placed in the order`
}
