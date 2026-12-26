import { describe, expect, it } from 'vitest'
import { type PrFacts, prState } from './prState'
import { type StripNotice, stripOf } from './prStrip'

const facts: PrFacts = { state: 'open', mine: true, questions: 0, approval: 'none', hasSession: true, allViewed: false, started: true, requests: 0, order: { step: 3, steps: 5, viewed: 2, cycle: 1 } }
const failure: StripNotice = { id: 'not-saved', label: 'Not saved', shape: 'stopped', leadsFrom: 'machine-down' }
const stale: StripNotice = { id: 'stale', label: 'New commits', shape: 'needs-you', leadsFrom: 'in-review' }
const skip: StripNotice = { id: 'skip', label: 'Builder files', shape: 'waiting' }

describe('the one strip of a PR', () => {
  it('the state leads and the rest waits', () => {
    const strip = stripOf(prState({ ...facts, questions: 1, requests: 2 }), [skip])
    expect(strip.lead?.state?.id).toBe('question')
    expect(strip.states.map(({ id }) => id)).toEqual(['ready-to-send'])
    expect(strip.notices).toEqual([skip])
  })

  it('a failure leads whatever the state is, and the state keeps its buttons in the list', () => {
    const strip = stripOf(prState({ ...facts, machineDown: { name: 'dev-vm' } }), [skip, failure])
    expect(strip.lead?.notice).toBe(failure)
    expect(strip.states[0]).toMatchObject({ id: 'machine-down', actions: [{ id: 'check-machine' }, { id: 'move-machine' }] })
    expect(strip.notices).toEqual([skip])
  })

  it('an old order leads over reading on, not over requests that wait to be sent', () => {
    expect(stripOf(prState(facts), [stale]).lead?.notice).toBe(stale)
    expect(stripOf(prState({ ...facts, requests: 1 }), [stale]).lead?.state?.id).toBe('ready-to-send')
  })

  it('offers both ways to approve in the list when something else leads', () => {
    const strip = stripOf(prState({ ...facts, allViewed: true }), [failure])
    expect(strip.states[0].actions.map(({ id }) => id)).toEqual(['approve-merge', 'approve', 'reorder'])
  })

  it('shows a failure while the review still loads', () => {
    expect(stripOf(null, [failure]).lead?.notice).toBe(failure)
    expect(stripOf(null, [skip])).toEqual({ lead: null, notices: [skip], states: [] })
  })
})
