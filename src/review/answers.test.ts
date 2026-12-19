import { describe, expect, it } from 'vitest'
import { type BtwEntry, turnsToHand, withHandedTurns } from '../lib/btw'
import { ASK_SESSION, unanswered, withAnswer, withoutUnanswered, withSuggestionAdded } from './answers'
import { STOPPED_BEFORE_START, STOPPED_BY_YOU } from '../factory/runText'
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

describe('a question you stopped', () => {
  const asked: ReviewState = { ...state, questions: [{ ...state.questions[0], messages: [{ role: 'me', text: 'why?', at: '1' }, { role: 'claude', text: 'Because.', at: '2' }, { role: 'me', text: 'try', at: '3' }] }] }

  it('says Stopped on your message instead of adding an answer', () => {
    const next = withAnswer(asked, 'ask:3', { text: STOPPED_BY_YOU, failed: true, at: '4' })
    expect(next.questions[0].messages).toEqual([...asked.questions[0].messages.slice(0, 2), { role: 'me', text: 'try', at: '3', stopped: true }])
    expect(withAnswer(asked, 'ask:3', { text: STOPPED_BEFORE_START, failed: true, at: '4' }).questions[0].messages[2].stopped).toBe(true)
    expect(withAnswer({ ...asked, commentChats: { '7': [{ role: 'me', text: 'x', at: '1' }] } }, 'reply:7', { text: STOPPED_BY_YOU, failed: true, at: '4', side: true }).commentChats).toEqual({ '7': [{ role: 'me', text: 'x', at: '1', stopped: true }] })
  })

  it('lets you remove only your messages nothing answered', () => {
    expect([...unanswered(asked.questions[0].messages)]).toEqual([2])
    expect([...unanswered([{ role: 'me', text: 'a', at: '1' }, { role: 'me', text: 'b', at: '2' }])]).toEqual([0, 1])
    expect([...unanswered([{ role: 'me', text: 'a', at: '1' }, { role: 'claude', text: 'b', at: '2' }])]).toEqual([])
    expect(withoutUnanswered(asked, 'ask:3', '3').questions[0].messages).toEqual(asked.questions[0].messages.slice(0, 2))
    expect(withoutUnanswered(asked, 'ask:3', '1')).toBe(asked)
  })

  it('removing the only message of a question removes the question', () => {
    expect(withoutUnanswered(state, 'ask:3', '1').questions).toEqual([])
    const chats = { ...state, commentChats: { '7': [{ role: 'me' as const, text: 'x', at: '1' }] } }
    expect(withoutUnanswered(chats, 'reply:7', '1').commentChats).toEqual({ '7': [] })
  })
})
