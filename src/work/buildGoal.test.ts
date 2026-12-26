import { describe, expect, it } from 'vitest'
import { blockedIn, doneIn, MAX_GOAL_RUNS, nextGoal, startGoal } from './buildGoal'

const order = ['S1', 'S2', 'S3']
const after = (overrides: Partial<Parameters<typeof nextGoal>[1]> = {}) => ({ order, done: [], blocked: '', progressed: true, ...overrides })

describe('nextGoal', () => {
  it('waits without starting Claude while every slice left is built in a session on another machine', () => {
    const next = nextGoal(startGoal(), after({ done: [order[0]], inSessions: order.slice(1), progressed: false }))
    expect(next).toEqual({ goal: { ...startGoal(), waiting: order.slice(1) }, continueWith: null })
  })

  it('starts Claude again for the slices that are not in a session, and stops waiting', () => {
    const next = nextGoal({ ...startGoal(), waiting: [order[1]] }, after({ inSessions: [order[1]] }))
    expect(next.continueWith).toEqual(order)
    expect(next.goal.waiting).toBeUndefined()
  })

  it('continues with the slices left while there is progress', () => {
    const next = nextGoal(startGoal(), after({ done: ['S1'] }))
    expect(next.continueWith).toEqual(['S2', 'S3'])
    expect(next.goal).toMatchObject({ active: true, runs: 2, idle: 0, stopped: null })
  })

  it('ends when every slice is done', () => {
    const next = nextGoal(startGoal(), after({ done: order }))
    expect(next.continueWith).toBeNull()
    expect(next.goal).toMatchObject({ active: false, stopped: null })
  })

  it('stops when Claude is blocked and needs Matan', () => {
    const next = nextGoal(startGoal(), after({ blocked: 'S2: no access to the staging bucket' }))
    expect(next.continueWith).toBeNull()
    expect(next.goal.stopped).toBe('Claude needs you: S2: no access to the staging bucket')
  })

  it('one run without progress is retried; the second in a row stops', () => {
    const once = nextGoal(startGoal(), after({ progressed: false }))
    expect(once.continueWith).toEqual(order)
    expect(once.goal.idle).toBe(1)
    const twice = nextGoal(once.goal, after({ progressed: false }))
    expect(twice.continueWith).toBeNull()
    expect(twice.goal.stopped).toContain('no progress')
  })

  it('progress resets the idle count', () => {
    const once = nextGoal(startGoal(), after({ progressed: false }))
    expect(nextGoal(once.goal, after()).goal.idle).toBe(0)
  })

  it('stops after the most runs one build may take', () => {
    const next = nextGoal({ ...startGoal(), runs: MAX_GOAL_RUNS }, after())
    expect(next.continueWith).toBeNull()
    expect(next.goal.stopped).toContain(`${MAX_GOAL_RUNS} tries`)
  })

  it('does nothing once the goal is off', () => {
    const off = { ...startGoal(), active: false, stopped: 'You stopped the build.' }
    expect(nextGoal(off, after())).toEqual({ goal: off, continueWith: null })
  })
})

describe('reading the answer', () => {
  it('doneIn joins every "done" list; blockedIn takes the last non-empty reason', () => {
    const answer = 'x\n{"started": ["S1"], "done": ["S1"], "blocked": ""}\ny\n{"started": ["S2"], "done": ["S2"], "blocked": "needs a flag"}'
    expect(doneIn(answer)).toEqual(['S1', 'S2'])
    expect(blockedIn(answer)).toBe('needs a flag')
    expect(blockedIn('{"blocked": ""}')).toBe('')
  })
})
