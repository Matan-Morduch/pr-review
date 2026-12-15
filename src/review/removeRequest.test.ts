import { describe, expect, it } from 'vitest'
import { withoutRequest } from './afterReview'
import { emptyReview, type ReviewState } from './types'

const request = (id: number, text: string) => ({ id, sectionId: null, path: null, lineKey: null, lineLabel: 'From the conversation', excerpt: '', text, createdAt: '2026-01-01T00:00:00Z' })
const cycle = { number: 1, headSha: 'a', startedAt: '2026-01-01T00:00:00Z', sections: null, lineKeys: {}, sentAt: null, finishedAt: null, summary: null, replies: [] }
const unsent: ReviewState = { ...emptyReview(), cycles: [{ ...cycle, comments: [request(1, 'by accident'), request(2, 'keep me')] }], nextCommentId: 3 }

describe('removing a review request', () => {
  it('takes an unsent request out of its cycle and keeps the others', () => {
    expect(withoutRequest(unsent, 1).cycles[0].comments.map((comment) => comment.id)).toEqual([2])
  })

  it('leaves the last request gone, so nothing is ready to send', () => {
    expect(withoutRequest(withoutRequest(unsent, 1), 2).cycles[0].comments).toEqual([])
  })

  it('refuses a request that was already sent', () => {
    const sent: ReviewState = { ...unsent, cycles: [{ ...unsent.cycles[0], sentAt: '2026-01-01T00:05:00Z' }] }
    expect(withoutRequest(sent, 1)).toBe(sent)
  })

  it('refuses a request of an earlier, sent cycle while a new one is open', () => {
    const earlier = { ...cycle, comments: [request(1, 'sent before')], sentAt: '2026-01-01T00:05:00Z' }
    const state: ReviewState = { ...unsent, cycles: [earlier, { ...cycle, number: 2, comments: [request(3, 'new')] }] }
    expect(withoutRequest(state, 1)).toBe(state)
  })
})
