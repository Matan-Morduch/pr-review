import { describe, expect, it } from 'vitest'
import type { ChildItem } from '../itemTypes'
import { waitingOn } from './waitingList'

const child = (id: string, over: Partial<ChildItem> = {}): ChildItem => ({ id, kind: 'bug', title: id, ticket: null, stage: 'decide', tone: 'you', next: 'Next: you, decide', isNew: false, ...over })
const card = (question: string, state: 'open' | 'answered' | 'skipped' | 'asked') => ({ question, state })

describe('waitingOn', () => {
  it('keeps bugs from the dev test; what moves without you and what is closed are apart', () => {
    const list = waitingOn([child('bug:x', { tone: 'moving' }), child('bug:dt:j1:0'), child('bug:y', { stage: 'done', tone: 'done' })], [], 0)
    expect(list.yours.map((entry) => entry.id)).toEqual(['bug:dt:j1:0'])
    expect(list.others.map((entry) => entry.id)).toEqual(['bug:x'])
    expect(list.closed.map((entry) => entry.id)).toEqual(['bug:y'])
  })

  it('keeps asked and answered questions apart from the open ones and hides skipped ones', () => {
    const list = waitingOn([], [card('A', 'answered'), card('B', 'skipped'), card('C', 'asked'), card('D', 'open')], 0)
    expect(list.questions.map((entry) => entry.question)).toEqual(['D'])
    expect(list.told.map((entry) => entry.question)).toEqual(['C', 'A'])
  })

  it('counts the open bugs that wait on you, open questions and the lead questions', () => {
    expect(waitingOn([child('bug:x'), child('bug:z', { tone: 'moving' }), child('bug:y', { stage: 'done' })], [card('A', 'open'), card('B', 'asked')], 2).count).toBe(4)
  })

  it('counts exactly the rows it lists under you', () => {
    const list = waitingOn([child('a', { tone: 'stopped' }), child('b'), child('c', { tone: 'moving' }), child('d', { tone: 'waiting' })], [card('A', 'open'), card('B', 'answered')], 0)
    expect(list.count).toBe(list.yours.length + list.questions.length)
    expect(list.yours.map((entry) => entry.id)).toEqual(['a', 'b'])
  })
})
