import { describe, expect, it, vi } from 'vitest'
import { placePrSession, type SessionDeps, startPrSession } from '../../server/prSession.ts'

const ref = { owner: 'anchor-g', repo: 'mono', number: 14738 }
const devVm = { id: 'dev-vm', name: 'dev-vm', host: 'dev-vm' }
const homebox = { id: 'homebox', name: 'homebox', host: 'homebox' }

const deps = (over: Partial<SessionDeps> = {}): SessionDeps => ({
  target: async () => null,
  builtMachine: async () => null,
  leadMachine: async () => null,
  projectMachine: async () => null,
  isDown: async () => false,
  freest: async () => homebox,
  setMachine: vi.fn(async () => undefined),
  checkout: vi.fn(async () => '/home/me/wt/14738'),
  fork: vi.fn(async () => ({ target: { cwd: '/l', worktree: '/l', sessionId: 'forked', started: true }, run: { id: 'run-1' } })),
  ...over,
})

describe('placePrSession', () => {
  it('puts a PR without a place on the freest machine', async () => {
    expect(await placePrSession(ref, deps())).toEqual({ machine: { id: 'homebox', name: 'homebox' }, fork: false })
  })

  it('forks from the lead of its project when the lead has a session', async () => {
    expect(await placePrSession(ref, deps({ leadMachine: async () => devVm }))).toEqual({ machine: { id: 'dev-vm', name: 'dev-vm' }, fork: true })
  })

  it('keeps the machine set for its project while it answers, and leaves it when it is down', async () => {
    expect((await placePrSession(ref, deps({ projectMachine: async () => devVm }))).machine.id).toBe('dev-vm')
    expect((await placePrSession(ref, deps({ projectMachine: async () => devVm, isDown: async () => true }))).machine.id).toBe('homebox')
  })

  it('puts a slice PR on the machine its build session is on, before the lead and the project machine', async () => {
    const used = deps({ builtMachine: async () => devVm, leadMachine: async () => homebox, projectMachine: async () => homebox })
    expect(await placePrSession(ref, used)).toEqual({ machine: { id: 'dev-vm', name: 'dev-vm' }, fork: false })
    const started = await startPrSession(ref, { branch: 'ancr-2713-s6-protect-pending' }, used)
    expect(used.fork).not.toHaveBeenCalled()
    expect(used.setMachine).toHaveBeenCalledWith(ref, 'dev-vm')
    expect(started.target.cwd).toBe('/home/me/wt/14738')
  })

  it('says so when no machine answers', async () => {
    await expect(placePrSession(ref, deps({ freest: async () => null }))).rejects.toThrow('No machine answers')
  })
})

describe('startPrSession', () => {
  it('opens a checkout on the chosen machine and gives a fresh session there', async () => {
    const used = deps()
    const started = await startPrSession(ref, { machine: 'homebox', branch: 's4' }, used)
    expect(used.setMachine).toHaveBeenCalledWith(ref, 'homebox')
    expect(used.checkout).toHaveBeenCalledWith(ref, 's4')
    expect(started.target).toMatchObject({ cwd: '/home/me/wt/14738', worktree: '/home/me/wt/14738', started: false })
    expect(started.target.sessionId).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('returns the session the PR already has without starting another', async () => {
    const known = { cwd: '/a', worktree: '/a', sessionId: 'known', started: true }
    const used = deps({ target: async () => known })
    expect((await startPrSession(ref, { branch: 's4' }, used)).target).toBe(known)
    expect(used.checkout).not.toHaveBeenCalled()
  })

  it('forks from the lead instead of starting an empty session', async () => {
    const used = deps({ leadMachine: async () => devVm })
    const started = await startPrSession(ref, { branch: 's4' }, used)
    expect(started.run?.id).toBe('run-1')
    expect(used.fork).toHaveBeenCalledWith(ref)
    expect(used.checkout).not.toHaveBeenCalled()
  })

  it('refuses a missing branch', async () => {
    await expect(startPrSession(ref, { branch: '' }, deps())).rejects.toThrow('branch')
  })
})
