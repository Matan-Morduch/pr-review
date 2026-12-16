import { describe, expect, it } from 'vitest'
import { acceptRecommended, answerDecision, decisionsOf, decisionsText, emptyDecisions, markSent, openDecisions, replaceDecisions, unsentDecisions, withDecisions } from './decisions'
import { emptyWork, type Question } from './work'

const AT = '2026-12-09T12:00:00.000Z'
const LATER = '2026-12-09T13:00:00.000Z'
const question = (id: string, text: string, recommended: string | null = '1', risky = false): Question => ({
  id,
  question: text,
  why: '',
  options: [
    { key: '1', label: 'Retry once', detail: '' },
    { key: '2', label: 'Fail loudly', detail: '' },
  ],
  recommended,
  evidence: '',
  board: null,
  risky,
})

describe('decision sets', () => {
  const set = { questions: [question('a1', 'Lost race?'), question('a2', 'Shutdown?', null)], answers: [] }

  it('keeps clarify on the old fields and plan and idea on their own', () => {
    const item = withDecisions(withDecisions(emptyWork('w-abc123', 'ticket', 'dev-vm', AT), 'plan', set), 'clarify', { questions: [question('q1', 'Round?')], answers: [] })
    expect(item.questions.map((entry) => entry.id)).toEqual(['q1'])
    expect(decisionsOf(item, 'plan').questions.map((entry) => entry.id)).toEqual(['a1', 'a2'])
    expect(decisionsOf(item, 'idea')).toEqual(emptyDecisions())
  })

  it('saves a pick or an own answer and refuses unknown ones', () => {
    const picked = answerDecision(set, { id: 'a1', choice: '2' }, AT)
    expect(picked.answers).toEqual([{ id: 'a1', choice: '2', own: null, at: AT, sentAt: null }])
    expect(answerDecision(picked, { id: 'a1', own: ' Retry twice ' }, LATER).answers).toEqual([{ id: 'a1', choice: null, own: 'Retry twice', at: LATER, sentAt: null }])
    expect(() => answerDecision(set, { id: 'zz', choice: '1' }, AT)).toThrow('Unknown question')
    expect(() => answerDecision(set, { id: 'a1', choice: '9' }, AT)).toThrow('Pick an option or write your own answer')
  })

  it('accepts the recommendation only where nothing is answered and one exists', () => {
    const accepted = acceptRecommended(answerDecision(set, { id: 'a1', choice: '2' }, AT), LATER)
    expect(accepted.answers).toEqual([{ id: 'a1', choice: '2', own: null, at: AT, sentAt: null }])
    const both = acceptRecommended({ ...set, questions: [question('a1', 'Lost race?'), question('a3', 'Logs?')] }, LATER)
    expect(both.answers.map((answer) => `${answer.id}:${answer.choice}`)).toEqual(['a1:1', 'a3:1'])
  })

  it('lists open questions, writes unsent answers as text and marks them sent', () => {
    const answered = answerDecision(set, { id: 'a1', choice: '1' }, AT)
    expect(openDecisions(answered).map((entry) => entry.id)).toEqual(['a2'])
    expect(unsentDecisions(answered)).toBe(1)
    expect(decisionsText(answered)).toBe('- a1: Lost race?\n  Option 1: Retry once')
    const sent = markSent(answered, LATER)
    expect(sent.answers[0].sentAt).toBe(LATER)
    expect(unsentDecisions(sent)).toBe(0)
  })

  it('keeps an answer while its question reads the same or was already sent', () => {
    const answered = markSent(answerDecision(answerDecision(set, { id: 'a1', choice: '1' }, AT), { id: 'a2', choice: '2' }, AT), AT)
    const pending = answerDecision(answered, { id: 'a2', choice: '1' }, LATER)
    const next = replaceDecisions(pending, [question('a2', 'Shutdown, reworded?'), question('a4', 'New?')])
    expect(next.questions.map((entry) => entry.id)).toEqual(['a1', 'a2', 'a4'])
    expect(next.answers.map((answer) => `${answer.id}:${answer.choice}:${answer.sentAt ? 'sent' : 'new'}`)).toEqual(['a1:1:sent', 'a2:2:sent'])
  })

  it('keeps an answered question that finding the questions again leaves out, with its answer, sent or not', () => {
    const sent = markSent(answerDecision(set, { id: 'a1', choice: '2' }, AT), AT)
    const pending = answerDecision(sent, { id: 'a2', choice: '1' }, LATER)
    const next = replaceDecisions(pending, [question('a5', 'New?')])
    expect(next.questions.map((entry) => `${entry.id}:${entry.question}`)).toEqual(['a1:Lost race?', 'a2:Shutdown?', 'a5:New?'])
    expect(next.answers.map((answer) => `${answer.id}:${answer.choice}:${answer.sentAt ? 'sent' : 'new'}`)).toEqual(['a1:2:sent', 'a2:1:new'])
    expect(openDecisions(next).map((entry) => entry.id)).toEqual(['a5'])
    expect(unsentDecisions(next)).toBe(1)
  })

  it('drops an open question that finding the questions again leaves out', () => {
    expect(replaceDecisions(set, [question('a5', 'New?')]).questions.map((entry) => entry.id)).toEqual(['a5'])
  })
})
