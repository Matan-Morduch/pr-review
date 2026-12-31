import { describe, expect, it } from 'vitest'
import type { ChildItem } from '../itemTypes'
import { waitingOn } from './waitingList'

const child = (id: string, over: Partial<ChildItem> = {}): ChildItem => ({ id, kind: 'bug', title: id, ticket: null, stage: 'decide', tone: 'you', next: 'Next: you, decide', isNew: false, ...over })
const card = (question: string, state: 'open' | 'answered' | 'skipped' | 'asked') => ({ question, state })

const names = (list: ReturnType<typeof waitingOn<ReturnType<typeof card>>>) => list.lines.map((line) => ('child' in line ? line.child.id : 'card' in line ? line.card.question : line.step.title))

describe('waitingOn', () => {
  it('keeps bugs from the dev test; what moves without you and what is closed are apart', () => {
    const list = waitingOn([child('bug:x', { tone: 'moving' }), child('bug:dt:j1:0'), child('bug:y', { stage: 'done', tone: 'done' })], [], 0)
    expect(names(list)).toEqual(['bug:dt:j1:0'])
    expect(list.others.map((entry) => entry.id)).toEqual(['bug:x'])
    expect(list.closed.map((entry) => entry.id)).toEqual(['bug:y'])
  })

  it('keeps asked and answered questions apart from the open ones and hides skipped ones', () => {
    const list = waitingOn([], [card('A', 'answered'), card('B', 'skipped'), card('C', 'asked'), card('D', 'open')], 0)
    expect(names(list)).toEqual(['D'])
    expect(list.told.map((entry) => entry.question)).toEqual(['C', 'A'])
  })

  it('counts the open bugs that wait on you, open questions and the lead questions', () => {
    expect(waitingOn([child('bug:x'), child('bug:z', { tone: 'moving' }), child('bug:y', { stage: 'done' })], [card('A', 'open'), card('B', 'asked')], 2).count).toBe(4)
  })

  it('counts exactly the rows it lists under you', () => {
    const list = waitingOn([child('a', { tone: 'stopped' }), child('b'), child('c', { tone: 'moving' }), child('d', { tone: 'waiting' })], [card('A', 'open'), card('B', 'answered')], 0)
    expect(list.count).toBe(3)
    expect(names(list)).toEqual(['a', 'b', 'A'])
  })

  it('follows the order of the Next card, names nothing twice and leaves nothing out', () => {
    const step = { title: 'Merge #3', detail: '', tone: 'you' as const, action: null }
    const list = waitingOn([child('bug:dt:j1:0'), child('bug:AB-9', { ticket: 'AB-9' }), child('bug:AB-7', { ticket: 'AB-7' })], [card('A', 'open')], 1, [{ child: 'bug:AB-9' }, step, { report: true }, { child: 'bug:gone' }])
    expect(names(list)).toEqual(['bug:AB-9', 'Merge #3', 'bug:dt:j1:0', 'A', 'bug:AB-7'])
    expect(list.count).toBe(6)
  })
})
