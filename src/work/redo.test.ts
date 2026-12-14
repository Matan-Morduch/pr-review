import { describe, expect, it } from 'vitest'
import { redoPrompt } from './redo'
import type { Answer, Question } from './work'

const question = (id: string, text: string): Question => ({ id, question: text, why: '', options: [{ key: 'A', label: 'Yes' }], recommended: null, evidence: '', board: null }) as unknown as Question
const answer = (id: string, over: Partial<Answer> = {}): Answer => ({ id, choice: 'A', own: null, at: 'x', sentAt: 'y', ...over })
const item = { redo: true, specDir: 'go/specs/042', questions: [question('Q1', 'Keep the number?'), question('Q2', 'Send a mail?')], answers: [answer('Q1'), answer('Q2', { sentAt: null })], planDecisions: { questions: [question('D1', 'One table?')], answers: [answer('D1', { choice: null, own: 'two tables' })] } }

describe('work that moved off a machine that stopped answering', () => {
  it('is told that what was not pushed is missing, and what Matan answered already', () => {
    const text = redoPrompt(item)
    expect(text).toContain('only what was pushed to GitHub')
    expect(text).toContain('go/specs/042/')
    expect(text).toMatch(/Q1: Keep the number\?\n {2}Option A: Yes/)
    expect(text).toContain('two tables')
    expect(text).not.toContain('Q2')
  })
  it('says nothing for work that never moved', () => expect(redoPrompt({ ...item, redo: undefined })).toBe(''))
})
