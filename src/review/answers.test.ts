import { describe, expect, it } from 'vitest'
import { type BtwEntry, turnsToHand, withHandedTurns } from '../lib/btw'
import { ASK_SESSION, withAnswer, withSuggestionAdded } from './answers'
import { emptyReview, type ReviewState } from './types'

const state: ReviewState = { ...emptyReview(), questions: [{ id: 3, path: 'a.go', lineKey: 'k', lineLabel: 'line 1', excerpt: '', messages: [{ role: 'me', text: 'why?', at: '1' }] }] }

describe('an answer to a question', () => {
  it('a suggested change is shown, never added by itself', () => {
    const next = withAnswer(state, 'ask:3', { text: 'It hides the reason.\n\nREVIEW-REQUEST: Rename it.', failed: false, at: '2' })
    expect(next.questions[0].messages[1]).toEqual({ role: 'claude', text: 'It hides the reason.', at: '2', suggests: [{ text: 'Rename it.' }] })
    expect(next.cycles).toEqual([])
    expect(withSuggestionAdded(next, 'ask:3', '2', 'Rename it.').questions[0].messages[1].suggests).toEqual([{ text: 'Rename it.', added: true }])
  })

  it('lands on the comment it was asked about, and says when a copy answered', () => {
    const next = withAnswer(state, 'reply:7', { text: 'No.', failed: false, at: '2', side: true })
    expect(next.commentChats).toEqual({ '7': [{ role: 'claude', text: 'No.', at: '2', side: true }] })
  })

  it('says when there is no answer, and leaves questions to the session to its transcript', () => {
    expect(withAnswer(state, 'ask:3', { text: 'ssh: no', failed: true, at: '2' }).questions[0].messages[1].text).toBe('Could not answer: ssh: no')
    expect(withAnswer(state, ASK_SESSION, { text: 'x', failed: false, at: '2' })).toBe(state)
  })
})

describe('side answers reach the main session', () => {
  const entry = (id: string, over: Partial<BtwEntry> = {}): BtwEntry => ({ id, question: `q ${id}`, answer: `a ${id}`, status: 'done', at: '', handed: false, ...over })
  it('once, with its next message, after what you wrote', () => {
    const turns = turnsToHand([entry('1', { handed: true }), entry('2'), entry('3', { status: 'running' }), entry('old', { handed: undefined })])
    expect(turns.map((turn) => turn.id)).toEqual(['2'])
    const prompt = withHandedTurns('Review cycle 2 of …', turns)
    expect(prompt.startsWith('Review cycle 2 of …')).toBe(true)
    expect(prompt).toContain('I asked: q 2\nA copy answered: a 2')
    expect(withHandedTurns('x', [])).toBe('x')
  })
})
