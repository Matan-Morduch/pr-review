import { describe, expect, it } from 'vitest'
import { nextQueueStep } from './queueStep'

const entry = { waitingOnRunId: 'chat-1', waitingOnKind: 'chat' }

describe('nextQueueStep', () => {
  it('waits while a run is still going', () => {
    expect(nextQueueStep(entry, { id: 'chat-1', status: 'running' })).toEqual({ action: 'wait' })
    expect(nextQueueStep(entry, { id: 'other', status: 'running' })).toEqual({ action: 'wait' })
  })

  it('starts once the awaited run is done', () => {
    expect(nextQueueStep(entry, { id: 'chat-1', status: 'done' })).toEqual({ action: 'start' })
  })

  it('starts when no run is known any more', () => {
    expect(nextQueueStep(entry, null)).toEqual({ action: 'start' })
  })

  it('skips with a reason when the awaited run failed or was stopped', () => {
    const step = nextQueueStep(entry, { id: 'chat-1', status: 'error' })
    expect(step.action).toBe('skip')
    expect(step.action === 'skip' && step.reason).toContain('chat run it waited for ended with an error')
  })

  it('starts when a later, different run failed', () => {
    expect(nextQueueStep(entry, { id: 'later', status: 'error' })).toEqual({ action: 'start' })
  })
})
