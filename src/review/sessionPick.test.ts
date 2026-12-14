import { describe, expect, it } from 'vitest'
import { pickSession } from './sessionPick'

const tree = (path: string, ...sessions: [string, string][]) => ({ path, sessions: sessions.map(([id, cwd]) => ({ id, cwd })) })
const asks = (seen: Parameters<typeof pickSession>[0]) => {
  const pick = pickSession(seen)
  return 'ask' in pick ? pick.ask : null
}

describe('which session the app takes by itself', () => {
  it('after Start a new session needs no second question when there is nothing to choose from', () => {
    const fresh = (seen: Parameters<typeof pickSession>[0]) => 'fresh' in pickSession(seen)
    expect(fresh({ live: [], worktrees: [] })).toBe(true)
    expect(fresh({ live: [], worktrees: [tree('/a')] })).toBe(true)
    expect(fresh({ live: ['/a'], worktrees: [tree('/a')] })).toBe(false)
    expect(fresh({ live: null, worktrees: [tree('/a')] })).toBe(false)
    expect(fresh({ live: [], worktrees: [tree('/a', ['a', '/a'], ['b', '/a'])] })).toBe(false)
  })

  it('the one free session in the PR’s own folder', () => {
    expect(pickSession({ live: ['/home/u/elsewhere', '/home/u/wt/10'], worktrees: [tree('/home/u/wt/1', ['a', '/home/u/wt/1'])] })).toEqual({ use: { cwd: '/home/u/wt/1', worktree: '/home/u/wt/1', sessionId: 'a', started: true } })
  })

  it.each([
    ['no checkout', { live: [], worktrees: [] }, /no checkout/],
    ['two checkouts', { live: [], worktrees: [tree('/a', ['a', '/a']), tree('/b', ['b', '/b'])] }, /2 folders/],
    ['two sessions', { live: [], worktrees: [tree('/a', ['a', '/a'], ['b', '/a'])] }, /2 sessions/],
    ['a session of a folder above', { live: [], worktrees: [tree('/a/b', ['a', '/a'])] }, /no Claude session yet/],
    ['one driven from a terminal', { live: ['/a'], worktrees: [tree('/a', ['a', '/a'])] }, /running in this PR/],
    ['one started deeper in the folder', { live: ['/a/src'], worktrees: [tree('/a', ['a', '/a'])] }, /running in this PR/],
    ['a machine that cannot tell', { live: null, worktrees: [tree('/a', ['a', '/a'])] }, /does not say/],
    ['an answer from before this was asked', { worktrees: [tree('/a', ['a', '/a'])] }, /does not say/],
  ])('asks you for %s', (_name, seen, said) => expect(asks(seen)).toMatch(said))
})
