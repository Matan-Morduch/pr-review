import { describe, expect, it } from 'vitest'
import { type Move, type Practice, played, readPractice, START, SUGGESTED, tasksOf } from './practice'

const after = (...moves: Move[]): Practice => moves.reduce(played, START)
const done = (state: Practice) => tasksOf(state).map((task) => task.done)

describe('the practice review', () => {
  it('goes ask, viewed, send', () => {
    expect(done(START)).toEqual([false, false, false])
    expect(done(after({ do: 'ask' }))).toEqual([true, false, false])
    expect(done(after({ do: 'ask' }, { do: 'suggested' }, { do: 'view' }, { do: 'send' }))).toEqual([true, true, true])
  })
  it('a request is kept once, and the question comes back to ask', () => {
    const state = after({ do: 'type', text: 'Return the error' }, { do: 'request' })
    expect(state).toMatchObject({ requests: ['Return the error'], asked: null, text: 'What happens if Save fails?' })
    expect(after({ do: 'ask' }, { do: 'suggested' }, { do: 'suggested' }).requests).toEqual([SUGGESTED])
  })
  it('does nothing with an empty box, or out of order', () => {
    expect(after({ do: 'type', text: '  ' }, { do: 'ask' }).asked).toBeNull()
    expect(after({ do: 'view' }).isViewed).toBe(false)
    expect(after({ do: 'ask' }, { do: 'send' }).isSent).toBe(false)
  })
  it('a review without a request takes what Claude suggested, so there is something to answer', () => {
    expect(after({ do: 'ask' }, { do: 'view' }, { do: 'send' }).requests).toEqual([SUGGESTED])
  })
  it('survives a reload, and starts again from something unreadable', () => {
    const state = after({ do: 'ask' }, { do: 'suggested' })
    expect(readPractice(JSON.parse(JSON.stringify(state)))).toEqual(state)
    expect(readPractice({ asked: 3 })).toEqual(START)
  })
})
