import { describe, expect, it } from 'vitest'
import { carriedText, carryNote, carryTargets, otherPrsIn, withCarriedComment } from './carry'
import type { CommentThread } from './threads'
import { emptyReview, type ReviewState } from './types'

const thread = (messages: CommentThread['messages']): CommentThread => ({
  id: 18,
  sectionId: null,
  path: 'model/price.go',
  lineKey: 'k',
  lineLabel: 'line 32',
  excerpt: '',
  cycle: 2,
  lastCycle: 2,
  sent: true,
  status: 'partly',
  messages,
})
const asked = { role: 'me' as const, text: 'Store the ids in the JSON too.', at: '' }
const reply = { role: 'claude' as const, status: 'partly' as const, text: 'Done in the model. The trigger lives in #13367, see also #13367 and #13366. Commit 4996af4, step #5.', at: '' }

describe('carrying a request to another PR', () => {
  it('finds other PRs named in a reply, not its own, not short numbers', () => {
    expect(otherPrsIn(reply.text, 13366)).toEqual([13367])
    expect(otherPrsIn('see anchor-g/mono#13480 and &#1234; and abc#999', 1)).toEqual([13480])
  })

  it('offers the PRs of the last reply until the request was carried there', () => {
    expect(carryTargets(thread([asked, reply]), 13366)).toEqual([13367])
    expect(carryTargets(thread([asked, reply, { role: 'me', text: carryNote(13367), at: '' }]), 13366)).toEqual([])
    expect(carryTargets(thread([asked]), 13366)).toEqual([])
  })

  it('writes a comment that stands on its own in the other PR', () => {
    const text = carriedText(thread([asked, reply, { role: 'me', text: carryNote(13480), at: '' }]), 'anchor-g/mono#13366')
    expect(text).toContain('Carried over from my review of anchor-g/mono#13366 (comment #18, model/price.go line 32)')
    expect(text).toContain('> Store the ids in the JSON too.')
    expect(text).toContain('> Done in the model.')
    expect(text).not.toContain('Carried to #13480')
  })

  it('adds the comment once to the open cycle', () => {
    const open: ReviewState = {
      ...emptyReview(),
      nextCommentId: 4,
      cycles: [{ number: 1, headSha: 'abc', startedAt: '', sections: null, lineKeys: {}, comments: [], sentAt: null, finishedAt: null, summary: null, replies: [] }],
    }
    const once = withCarriedComment(open, 'text')
    expect(once.cycles[0].comments).toMatchObject([{ id: 4, text: 'text', path: null, lineLabel: 'Carried from another PR' }])
    expect(once.nextCommentId).toBe(5)
    expect(withCarriedComment(once, 'text')).toBe(once)
  })
})
