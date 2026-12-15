import { describe, expect, it } from 'vitest'
import { createGithubCache } from '../../server/githubCache.ts'

interface Pr {
  sha: string
  title: string
}

const settled = async () => {
  for (let step = 0; step < 10; step += 1) await Promise.resolve()
}

// GitHub as a value we change by hand; the light query answers with the head sha only.
const world = (options: { maxEntries?: number; maxBytes?: number } = {}) => {
  let clock = 1_000_000
  const github = new Map<string, Pr>([['a/b#1', { sha: 's1', title: 'one' }]])
  const calls = { load: 0, look: 0 }
  const published: string[] = []
  let lookFails = false
  const cache = createGithubCache<Pr>({
    load: async (key) => {
      calls.load += 1
      const pr = github.get(key)
      if (!pr) throw new Error(`no ${key}`)
      return { ...pr }
    },
    stamp: (pr) => pr.sha,
    look: async (keys) => {
      calls.look += 1
      if (lookFails) throw new Error('GitHub is down')
      return new Map(keys.flatMap((key) => (github.has(key) ? [[key, github.get(key)!.sha] as const] : [])))
    },
    publish: (key) => published.push(key),
    clock: () => clock,
    recheckMs: 5_000,
    maxUncheckedMs: 120_000,
    maxEntries: options.maxEntries ?? 10,
    maxBytes: options.maxBytes ?? 1_000_000,
  })
  return {
    cache,
    github,
    calls,
    published,
    wait: (ms: number) => void (clock += ms),
    failLook: () => void (lookFails = true),
  }
}

describe('a kept GitHub answer', () => {
  it('loads once, then a kept answer is served without asking GitHub again', async () => {
    const app = world()
    const first = await app.cache.get('a/b#1', { kept: true })
    expect(first.value.title).toBe('one')
    const second = await app.cache.get('a/b#1', { kept: true })
    expect(second.value).toEqual(first.value)
    expect(second.fetchedAt).toBe(first.fetchedAt)
    expect(app.calls).toEqual({ load: 1, look: 0 })
  })

  it('serves the kept answer at once and checks it behind, when it was checked a while ago', async () => {
    const app = world()
    await app.cache.get('a/b#1', { kept: true })
    app.wait(10_000)
    app.github.set('a/b#1', { sha: 's2', title: 'two' })
    const served = await app.cache.get('a/b#1', { kept: true })
    expect(served.value.title).toBe('one')
    await settled()
    expect(app.calls.look).toBe(1)
    expect(app.calls.load).toBe(2)
    expect(app.published).toEqual(['a/b#1'])
    expect((await app.cache.get('a/b#1', { kept: true })).value.title).toBe('two')
  })

  it('a request that does not take a kept answer checks GitHub first, and reloads only what moved', async () => {
    const app = world()
    await app.cache.get('a/b#1', { kept: true })
    const same = await app.cache.get('a/b#1', { kept: false })
    expect(same.value.title).toBe('one')
    expect(app.calls).toEqual({ load: 1, look: 1 })
    app.github.set('a/b#1', { sha: 's2', title: 'two' })
    const moved = await app.cache.get('a/b#1', { kept: false })
    expect(moved.value.title).toBe('two')
    expect(app.calls).toEqual({ load: 2, look: 2 })
    expect(app.published).toEqual(['a/b#1'])
  })

  it('never serves an answer unchecked for longer than the bound', async () => {
    const app = world()
    await app.cache.get('a/b#1', { kept: true })
    app.github.set('a/b#1', { sha: 's2', title: 'two' })
    app.wait(121_000)
    expect((await app.cache.get('a/b#1', { kept: true })).value.title).toBe('two')
  })

  it('loads in full when the light check cannot answer', async () => {
    const app = world()
    await app.cache.get('a/b#1', { kept: true })
    app.failLook()
    app.github.set('a/b#1', { sha: 's1', title: 'renamed' })
    expect((await app.cache.get('a/b#1', { kept: false })).value.title).toBe('renamed')
  })

  it('a check of many keys reloads and announces only the ones that changed', async () => {
    const app = world()
    app.github.set('a/b#2', { sha: 't1', title: 'other' })
    await app.cache.get('a/b#1', { kept: true })
    await app.cache.get('a/b#2', { kept: true })
    app.github.set('a/b#2', { sha: 't2', title: 'other, pushed' })
    await app.cache.check(app.cache.keys())
    expect(app.calls.look).toBe(1)
    expect(app.calls.load).toBe(3)
    expect(app.published).toEqual(['a/b#2'])
  })

  it('a reload that brings the same answer announces nothing', async () => {
    const app = world()
    await app.cache.get('a/b#1', { kept: true })
    app.github.set('a/b#1', { sha: 's1', title: 'one' })
    await app.cache.check(['a/b#1'])
    expect(app.published).toEqual([])
  })

  it('does not reload again and again when the light answer never matches the kept one', async () => {
    const lookOnly = createGithubCache<Pr>({
      load: async () => ({ sha: 'rest-sha', title: 'one' }),
      stamp: (pr) => pr.sha,
      look: async (keys) => new Map(keys.map((key) => [key, 'graphql-sha'])),
      publish: () => undefined,
      recheckMs: 5_000,
      maxUncheckedMs: 120_000,
      maxEntries: 10,
      maxBytes: 1_000_000,
    })
    await lookOnly.get('a/b#1', { kept: true })
    await lookOnly.check(['a/b#1'])
    const loadsAfterFirstMismatch = lookOnly.stats().loads
    await lookOnly.check(['a/b#1'])
    await lookOnly.check(['a/b#1'])
    expect(lookOnly.stats().loads).toBe(loadsAfterFirstMismatch)
  })

  it('shares one load between requests that arrive together', async () => {
    const app = world()
    await Promise.all([app.cache.get('a/b#1', { kept: true }), app.cache.get('a/b#1', { kept: true }), app.cache.get('a/b#1', { kept: false })])
    expect(app.calls.load).toBe(1)
  })

  it('does not keep a failed load', async () => {
    const app = world()
    await expect(app.cache.get('a/b#9', { kept: true })).rejects.toThrow('no a/b#9')
    expect(app.cache.keys()).toEqual([])
  })

  it('keeps at most so many entries, dropping the least recently used', async () => {
    const app = world({ maxEntries: 2 })
    for (const n of [1, 2, 3]) app.github.set(`a/b#${n}`, { sha: `s${n}`, title: `pr ${n}` })
    await app.cache.get('a/b#1', { kept: true })
    await app.cache.get('a/b#2', { kept: true })
    await app.cache.get('a/b#1', { kept: true })
    await app.cache.get('a/b#3', { kept: true })
    expect(app.cache.keys().sort()).toEqual(['a/b#1', 'a/b#3'])
  })

  it('keeps at most so many bytes', async () => {
    const app = world({ maxBytes: 100 })
    app.github.set('a/b#1', { sha: 's1', title: 'x'.repeat(60) })
    app.github.set('a/b#2', { sha: 's2', title: 'y'.repeat(60) })
    await app.cache.get('a/b#1', { kept: true })
    await app.cache.get('a/b#2', { kept: true })
    expect(app.cache.keys()).toEqual(['a/b#2'])
  })

  it('warms keys it does not hold yet, a few at a time, and leaves held ones alone', async () => {
    const app = world()
    for (const n of [2, 3, 4]) app.github.set(`a/b#${n}`, { sha: `s${n}`, title: `pr ${n}` })
    await app.cache.get('a/b#1', { kept: true })
    await app.cache.warm(['a/b#1', 'a/b#2', 'a/b#3', 'a/b#4', 'a/b#404'], 2)
    expect(app.calls.load).toBe(5)
    expect(app.cache.keys().sort()).toEqual(['a/b#1', 'a/b#2', 'a/b#3', 'a/b#4'])
    expect(app.published).toEqual([])
  })

  it('names the keys a page asked for lately, apart from the warmed ones', async () => {
    const app = world()
    app.github.set('a/b#2', { sha: 's2', title: 'pr 2' })
    await app.cache.get('a/b#1', { kept: true })
    await app.cache.warm(['a/b#2'], 1)
    expect(app.cache.keys({ askedWithinMs: 60_000 })).toEqual(['a/b#1'])
    app.wait(61_000)
    expect(app.cache.keys({ askedWithinMs: 60_000 })).toEqual([])
  })
})
