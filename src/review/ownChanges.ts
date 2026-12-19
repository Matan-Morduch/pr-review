import type { ReviewState } from './types'

export interface UncommittedFile {
  path: string
  at: string | null
}

export interface CheckoutFound {
  busy: boolean
  reason: string | null
  uncommitted?: UncommittedFile[]
}

export interface CheckoutVerdict {
  busy: boolean
  reason: string | null
  ownChanges: number
}

// sentAt is saved only once the run started; finishedAt after it ended, so past it only the clocks of two machines may differ.
const BEFORE_SENT_MS = 60_000
const CLOCK_SKEW_MS = 5_000

const reviewRuns = (state: ReviewState) =>
  state.cycles.flatMap((cycle) => (cycle.sentAt && cycle.finishedAt ? [{ from: Date.parse(cycle.sentAt) - BEFORE_SENT_MS, to: Date.parse(cycle.finishedAt) + CLOCK_SKEW_MS }] : []))

export const leftByOwnReview = (state: ReviewState, files: readonly UncommittedFile[]): boolean => {
  const runs = reviewRuns(state)
  return (
    files.length > 0 &&
    files.every((file) => {
      const at = file.at === null ? Number.NaN : Date.parse(file.at)
      return runs.some((run) => at >= run.from && at <= run.to)
    })
  )
}

export const checkoutVerdict = (state: ReviewState, found: CheckoutFound): CheckoutVerdict => {
  const files = found.uncommitted ?? []
  if (found.busy && leftByOwnReview(state, files)) return { busy: false, reason: null, ownChanges: files.length }
  return { busy: found.busy, reason: found.reason, ownChanges: 0 }
}
