import { describe, expect, it } from 'vitest'
import { askedByNext, questionCards, questionPlain, questionHeading, questionNote } from './openQuestion'

const NOW = Date.parse('2026-12-15T12:00:00Z')
const question = { askedBy: 'lead' as const, askedAt: '2026-12-09T14:53:00Z', times: 3, found: 'chat' as const }

describe('the open question card', () => {
  it('says on which project Claude asked and when', () => {
    expect(questionHeading(question, 'IWA bugs', NOW)).toBe('Open question from Claude on IWA bugs · asked 5 days ago')
    expect(questionHeading(question, '', NOW)).toBe('Open question from Claude · asked 5 days ago')
  })

  it('says how often it was asked and where the app found it', () => {
    expect(questionNote(question)).toBe('asked 3 times · found in the conversation')
    expect(questionNote({ times: 1, found: 'asked' })).toBe('')
  })

  const open = { id: 'q:ab-1:ab-9', project: 'AB-1', ticket: 'AB-9', askedBy: 'lead' as const, text: 'Round half up (A) or down (B)?', options: [{ key: 'A', text: 'half up' }, { key: 'B', text: 'down' }], recommended: 'A', askedAt: question.askedAt, lastAskedAt: question.askedAt, times: 1, found: 'asked' as const, state: 'open' as const }
  const asking = { who: 'you' as const, tone: 'you' as const, text: "Next: you, answer Claude's question", sub: open.text, action: { label: 'Answer', do: 'question' as const, data: { question: open.id } }, more: [] }

  it("finds the question Next asks among the page's questions, and nothing when Next asks none or another", () => {
    expect(askedByNext(asking, [open])).toEqual(open)
    expect(askedByNext({ ...asking, action: { label: 'Close…', do: 'close' } }, [open])).toBeNull()
    expect(askedByNext(asking, [])).toBeNull()
  })

  it('opens the question on Answer on a ticket page, and lists every question on a project page', () => {
    expect(questionCards([open], { list: false, asks: true, open: false })).toEqual([])
    expect(questionCards([open], { list: false, asks: true, open: true })).toEqual([open])
    expect(questionCards([open], { list: false, asks: false, open: false })).toEqual([open])
    expect(questionCards([open], { list: true, asks: false, open: false })).toEqual([open])
  })

  it('says in plain words what is asked, about which ticket, and where the answer goes', () => {
    expect(questionPlain(open, 'Rounding of totals')).toBe('Claude waits for your decision on AB-9 (Rounding of totals) before it goes on: A, half up (Claude recommends it), or B, down. You can also answer in your own words. Claude gets your answer as your message.')
    expect(questionPlain({ ...open, options: [], recommended: null }, '')).toBe('Claude waits for your answer on AB-9 before it goes on. Claude gets your answer as your message.')
  })

  it('ends the choices with one period, also when the last option already ends in punctuation', () => {
    const sentences = { ...open, options: [{ key: 'A', text: 'A new ticket.' }, { key: 'B', text: 'An extra pull request in my worktree.' }] }
    expect(questionPlain(sentences, '')).toBe('Claude waits for your decision on AB-9 before it goes on: A, A new ticket. (Claude recommends it), or B, An extra pull request in my worktree. You can also answer in your own words. Claude gets your answer as your message.')
    expect(questionPlain({ ...sentences, recommended: 'B' }, '')).toContain('in my worktree. (Claude recommends it). You can also')
    expect(questionPlain({ ...sentences, options: [{ key: 'A', text: 'Is it safe?' }, { key: 'B', text: 'Ship it!' }] }, '')).toContain('B, Ship it! You can also')
  })
})
