import { describe, expect, it } from 'vitest'
import { builtOn, ownersFrom, prMachineOf } from './builtOn'

const work = ownersFrom({
  ticket: 'ANCR-2713',
  sessions: [
    { name: 'ancr-2713-s2', machine: 'homebox', branch: 'ancr-2713-s2-create-contacts', at: '2026-12-17T11:57:04.367Z' },
    { name: 'ancr-2713-s6', machine: 'anchor-mac', branch: 'ancr-2713-s6-protect-pending', at: '2026-12-17T11:57:00.000Z', error: 'did not start' },
    { name: 'ancr-2713-s6', machine: 'dev-vm', branch: 'ancr-2713-s6-protect-pending', at: '2026-12-17T11:57:10.890Z' },
  ],
  buildMarks: { S2: { state: 'done', pr: 15384 }, S6: { state: 'done', pr: 15405 } },
})!

describe('builtOn', () => {
  it('finds the machine of the slice session that opened the PR', () => {
    expect(builtOn([work], { number: 15405 })).toEqual({ machine: 'dev-vm', session: 'ancr-2713-s6', slice: 'S6' })
    expect(builtOn([work], { number: 15384 })?.machine).toBe('homebox')
  })

  it('finds a session by the PR branch before the PR is marked', () => {
    const unmarked = { ...work, buildMarks: {} }
    expect(builtOn([unmarked], { number: 15405, branch: 'ancr-2713-s6-protect-pending' })).toEqual({ machine: 'dev-vm', session: 'ancr-2713-s6', slice: null })
  })

  it('knows nothing of a PR no work session built', () => {
    expect(builtOn([work], { number: 99999, branch: 'someone-else' })).toBeNull()
    expect(builtOn([ownersFrom({ ticket: 'X-1' })!], { number: 15405 })).toBeNull()
  })
})

describe('prMachineOf', () => {
  const s6 = { machine: 'dev-vm', session: 'ancr-2713-s6' }

  it('prefers the build machine over a machine saved by itself for the project', () => {
    expect(prMachineOf('homebox', s6, null)).toBe('dev-vm')
  })

  // The live #15405: a stale saved homebox and a session in the build checkout on dev-vm sent every order to homebox.
  it('is the build machine while the PR session works in the build session checkout, whatever was saved', () => {
    expect(prMachineOf('homebox', s6, { worktree: '/home/matanmorduch/pr-review-work/sessions/ancr-2713-s6' })).toBe('dev-vm')
    expect(prMachineOf('homebox', s6, { worktree: '/Users/matan/pr-review-work/sessions/ancr-2713-s6/' })).toBe('dev-vm')
  })

  it('keeps the saved machine when the PR has its own session elsewhere, or nothing was built', () => {
    expect(prMachineOf('homebox', s6, { worktree: '/home/matan/pr-review-worktrees/mono-15405' })).toBe('homebox')
    expect(prMachineOf('homebox', s6, { worktree: '/home/matan/pr-review-worktrees/ancr-2713-s6' })).toBe('homebox')
    expect(prMachineOf('homebox', s6, { worktree: '/home/matan/pr-review-work/sessions/ancr-2713-s66' })).toBe('homebox')
    expect(prMachineOf('homebox', null, null)).toBe('homebox')
    expect(prMachineOf(null, null, null)).toBeNull()
  })
})
