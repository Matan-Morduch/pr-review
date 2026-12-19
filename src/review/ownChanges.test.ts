import { describe, expect, it } from 'vitest'
import { checkoutVerdict, leftByOwnReview } from './ownChanges'
import { emptyReview, type ReviewCycle, type ReviewState } from './types'

const cycle = (over: Partial<ReviewCycle>): ReviewCycle => ({ number: 1, headSha: 'h', startedAt: '2026-12-19T18:10:00Z', sections: null, lineKeys: {}, comments: [], sentAt: null, finishedAt: null, summary: null, replies: [], ...over })
const reviewed: ReviewState = {
  ...emptyReview(),
  cycles: [cycle({ sentAt: '2026-12-19T18:43:22.945Z', finishedAt: '2026-12-19T18:49:14.041Z' }), cycle({ number: 2, startedAt: '2026-12-19T21:24:33Z' })],
}
const file = (path: string, at: string | null) => ({ path, at })
const dirty = (files: { path: string; at: string | null }[]) => ({ busy: true, reason: `${files.length} files have uncommitted changes`, uncommitted: files })

describe('uncommitted changes left by an earlier review of this PR', () => {
  it('are its own when every file was last written while one of its review runs ran', () => {
    expect(leftByOwnReview(reviewed, [file('a.go', '2026-12-19T18:45:07Z'), file('b.go', '2026-12-19T18:47:33Z')])).toBe(true)
  })

  it('count a write just before the send was saved, as the run starts first, and allow only clock skew after the answer came', () => {
    expect(leftByOwnReview(reviewed, [file('a.go', '2026-12-19T18:42:30Z'), file('b.go', '2026-12-19T18:49:17Z')])).toBe(true)
    expect(leftByOwnReview(reviewed, [file('a.go', '2026-12-19T18:45:07Z'), file('b.go', '2026-12-19T18:49:40Z')])).toBe(false)
  })

  it('are not its own when one file was written outside every review run, or its time is unknown', () => {
    expect(leftByOwnReview(reviewed, [file('a.go', '2026-12-19T18:45:07Z'), file('b.go', '2026-12-19T19:30:00Z')])).toBe(false)
    expect(leftByOwnReview(reviewed, [file('a.go', '2026-12-19T18:45:07Z'), file('gone.go', null)])).toBe(false)
    expect(leftByOwnReview(reviewed, [])).toBe(false)
  })

  it('never count a review that was not sent or has not answered yet', () => {
    const running: ReviewState = { ...emptyReview(), cycles: [cycle({ sentAt: '2026-12-19T18:43:00Z' })] }
    expect(leftByOwnReview(running, [file('a.go', '2026-12-19T18:45:00Z')])).toBe(false)
  })
})

describe('the checkout check before a review is sent', () => {
  it('lets the review go when the only thing in the way is what its own earlier review left', () => {
    expect(checkoutVerdict(reviewed, dirty([file('a.go', '2026-12-19T18:45:07Z')]))).toEqual({ busy: false, reason: null, ownChanges: 1 })
  })

  it('keeps it waiting for changes somebody else made, or for a merge in progress', () => {
    expect(checkoutVerdict(reviewed, dirty([file('a.go', '2026-12-19T20:00:00Z')]))).toEqual({ busy: true, reason: '1 files have uncommitted changes', ownChanges: 0 })
    expect(checkoutVerdict(reviewed, { busy: true, reason: 'a merge is in progress and not committed' })).toEqual({ busy: true, reason: 'a merge is in progress and not committed', ownChanges: 0 })
  })

  it('passes a free checkout as it is', () => {
    expect(checkoutVerdict(reviewed, { busy: false, reason: null })).toEqual({ busy: false, reason: null, ownChanges: 0 })
  })
})
