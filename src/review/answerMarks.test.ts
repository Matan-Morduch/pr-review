import { describe, expect, it } from 'vitest'
import { markOf, marksByPath, marksByStep, newAnswers, threadKey } from './answerMarks'
import type { QuestionThread } from './types'

const thread = (id: number, path: string, lineKey: string, roles: ('me' | 'claude')[], sectionId?: string): QuestionThread => ({
  id, path, lineKey, lineLabel: `line ${id}`, excerpt: '', ...(sectionId ? { sectionId } : {}),
  messages: roles.map((role, at) => ({ role, text: role, at: `2026-12-14T10:0${at}:00.000Z` })),
})
const sections: { id: string; keys: Record<string, string[]> }[] = [
  { id: 'a', keys: { 'x.go': ['1', '2'] } },
  { id: 'b', keys: { 'y.go': ['5'] } },
]

describe('marks for answers to your questions', () => {
  it('an answer you have not seen is new; once seen it is quiet; a question without an answer yet is asked', () => {
    const answered = thread(1, 'x.go', '2', ['me', 'claude'])
    expect(markOf(answered, {})).toBe('new')
    expect(markOf(answered, { [threadKey(answered)]: answered.messages[1].at })).toBe(null)
    expect(markOf(thread(2, 'x.go', '1', ['me']), {})).toBe('asked')
  })

  it('a follow-up answered after you looked is new again', () => {
    const later = thread(1, 'x.go', '2', ['me', 'claude', 'me', 'claude'])
    expect(markOf(later, { [threadKey(later)]: later.messages[1].at })).toBe('new')
  })

  it('a step shows the strongest mark of its questions, found by section or by line', () => {
    const threads = [thread(1, 'x.go', '1', ['me']), thread(2, 'x.go', '2', ['me', 'claude']), thread(3, 'z.go', '9', ['me'], 'b')]
    expect(marksByStep(threads, sections, {})).toEqual(new Map([['a', 'new'], ['b', 'asked']]))
    expect(marksByPath(threads, {})).toEqual(new Map([['x.go', 'new'], ['z.go', 'asked']]))
  })

  it('new answers come in the order of the steps', () => {
    const threads = [thread(7, 'y.go', '5', ['me', 'claude']), thread(3, 'x.go', '1', ['me', 'claude']), thread(4, 'q.go', '1', ['me', 'claude'])]
    expect(newAnswers(threads, sections, {}).map((found) => found.id)).toEqual([3, 7, 4])
  })
})
