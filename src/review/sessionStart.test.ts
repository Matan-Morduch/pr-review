import { describe, expect, it, vi } from 'vitest'
import { startSessionFor } from './sessionStart'

const target = { cwd: '/wt/14738', worktree: '/wt/14738', sessionId: 'new', started: false }

describe('startSessionFor', () => {
  it('says where it starts, then starts the session there', async () => {
    const told = vi.fn()
    const start = vi.fn(async () => ({ target }))
    const started = await startSessionFor({ place: async () => ({ machine: { id: 'homebox', name: 'homebox' }, fork: false }), start, told })
    expect(told).toHaveBeenCalledWith('Starting a session on homebox…')
    expect(start).toHaveBeenCalledWith('homebox')
    expect(started).toEqual({ target, runId: null })
  })

  it('hands back the run of a fork from the lead, so a question waits for it', async () => {
    const started = await startSessionFor({ place: async () => ({ machine: { id: 'dev-vm', name: 'dev-vm' }, fork: true }), start: async () => ({ target, run: { id: 'run-7' } }), told: () => undefined })
    expect(started).toEqual({ target, runId: 'run-7' })
  })

  it('says plainly what failed when no machine answers', async () => {
    const start = vi.fn()
    const started = await startSessionFor({ place: async () => Promise.reject(new Error('No machine answers or has room right now')), start, told: () => undefined })
    expect(started).toEqual({ failed: 'No session could start: No machine answers or has room right now' })
    expect(start).not.toHaveBeenCalled()
  })

  it('names the machine when starting there failed', async () => {
    const started = await startSessionFor({ place: async () => ({ machine: { id: 'homebox', name: 'homebox' }, fork: false }), start: async () => Promise.reject(new Error('No checkout of s4 could be made')), told: () => undefined })
    expect(started).toEqual({ failed: 'No session could start on homebox: No checkout of s4 could be made' })
  })
})
