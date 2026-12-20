import { describe, expect, it } from 'vitest'
import { withQueuedRequest } from './queuedRequest'
import { emptyReview, openCycle } from './types'

const NOW = '2026-12-20T10:00:00.000Z'

describe('a request queued for the next Send review', () => {
  it('opens a cycle on a PR never reviewed, and waits there unsent', () => {
    const state = withQueuedRequest(null, 'abc', 'Add a data-testid', 'From the feature E2E suite', NOW)
    expect(openCycle(state)).toMatchObject({ headSha: 'abc', sentAt: null, comments: [{ id: 1, sectionId: null, path: null, lineKey: null, lineLabel: 'From the feature E2E suite', excerpt: '', text: 'Add a data-testid', createdAt: NOW }] })
    expect(state.nextCommentId).toBe(2)
  })
  it('joins the open cycle and keeps what is there', () => {
    const first = withQueuedRequest({ ...emptyReview(), nextCommentId: 5 }, 'abc', 'one', 'x', NOW)
    const second = withQueuedRequest(first, 'def', 'two', 'x', NOW)
    expect(openCycle(second)?.comments.map((comment) => [comment.id, comment.text])).toEqual([[5, 'one'], [6, 'two']])
    expect(second.cycles).toHaveLength(1)
  })
  it('asked twice is one request', () => {
    const once = withQueuedRequest(null, 'abc', 'one', 'x', NOW)
    expect(withQueuedRequest(once, 'abc', 'one', 'x', NOW)).toEqual(once)
  })
})
