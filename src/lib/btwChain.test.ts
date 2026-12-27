import { describe, expect, it } from 'vitest'
import { sidePrompt } from '../work/prompts'
import { type BtwEntry, earlierSideTurns } from './btw'

const entry = (question: string, answer: string, status: BtwEntry['status'] = 'done'): BtwEntry => ({ id: question, question, answer, status, at: '' })

describe('side questions follow up on each other', () => {
  it('gives the next copy the earlier questions with their answers', () => {
    const prompt = sidePrompt('and the second one?', earlierSideTurns([entry('Which slices are red?', 'S3 and S6.')]))
    expect(prompt).toContain('Matan asked: Which slices are red?\nAnswer: S3 and S6.')
    expect(prompt.endsWith('Question: and the second one?')).toBe(true)
    expect(prompt).toContain('Do not change any file, branch or pull request')
  })

  it('leaves out questions without an answer, and says nothing about earlier ones when there are none', () => {
    expect(earlierSideTurns([entry('lost', 'ssh noise', 'error'), entry('now', '', 'running')])).toEqual([])
    expect(sidePrompt('why?')).not.toContain('Earlier side questions')
  })

  it('keeps the newest ones when they are many or long', () => {
    expect(earlierSideTurns(Array.from({ length: 10 }, (_, at) => entry(`q${at}`, 'a'))).map((turn) => turn.question)).toEqual(['q4', 'q5', 'q6', 'q7', 'q8', 'q9'])
    const long = earlierSideTurns(Array.from({ length: 5 }, (_, at) => entry(`q${at}`, 'x'.repeat(9000))))
    expect(long.length).toBeLessThan(5)
    expect(long.at(-1)?.question).toBe('q4')
    expect(long[0].answer.length).toBeLessThan(4100)
  })
})
