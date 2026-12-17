import { describe, expect, it, vi } from 'vitest'
import { walkthroughFolder } from './walkthroughFolder'

const session = { cwd: '/wt/s6', worktree: '/wt/s6', sessionId: 'abc', started: true }

describe('walkthroughFolder', () => {
  it('runs in the folder of the PR session', async () => {
    const pick = vi.fn()
    expect(await walkthroughFolder({ session: () => session, pick, start: vi.fn(), folder: vi.fn() })).toBe('/wt/s6')
    expect(pick).not.toHaveBeenCalled()
  })

  it('starts the PR session where the app places it when the PR has none, and runs in its folder', async () => {
    let current: typeof session | null = null
    const start = vi.fn(async () => {
      current = { ...session, worktree: '/wt/new', started: false }
      return null
    })
    const folder = vi.fn()
    expect(await walkthroughFolder({ session: () => current, pick: async () => ({ fresh: true }), start, folder })).toBe('/wt/new')
    expect(start).toHaveBeenCalledOnce()
    expect(folder).not.toHaveBeenCalled()
  })

  it('takes the one free session the app picks by itself', async () => {
    let current: typeof session | null = null
    const pick = vi.fn(async () => {
      current = session
      return null
    })
    expect(await walkthroughFolder({ session: () => current, pick, start: vi.fn(), folder: vi.fn() })).toBe('/wt/s6')
  })

  it('says why when no session could start', async () => {
    await expect(walkthroughFolder({ session: () => null, pick: async () => ({ fresh: true }), start: async () => 'No session could start: No machine answers or has room right now', folder: vi.fn() })).rejects.toThrow(
      'No session could start: No machine answers or has room right now',
    )
  })

  it('stays a run of its own in the PR folder when the app would ask which session, such as a build session running there', async () => {
    const start = vi.fn()
    expect(await walkthroughFolder({ session: () => null, pick: async () => ({ fresh: false }), start, folder: async () => '/wt/s6' })).toBe('/wt/s6')
    expect(start).not.toHaveBeenCalled()
  })

  it('falls back to the PR folder when the machine could not be asked', async () => {
    expect(await walkthroughFolder({ session: () => null, pick: async () => Promise.reject(new Error('ssh timed out')), start: vi.fn(), folder: async () => '/wt/s6' })).toBe('/wt/s6')
  })
})
