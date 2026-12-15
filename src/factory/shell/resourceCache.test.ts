import { describe, expect, it } from 'vitest'
import { createResourceCache, shownFor } from './resourceCache'

describe('the shared answer cache', () => {
  it('gives back the last answer for a path, and nothing for a path never asked', () => {
    const cache = createResourceCache({ max: 3, maxAgeMs: 60_000 })
    cache.write('/item?id=a', { title: 'A' }, 0)
    expect(cache.read('/item?id=a', 10)).toEqual({ title: 'A' })
    expect(cache.read('/item?id=b', 10)).toBeNull()
  })

  it('keeps only the newest answer of a path', () => {
    const cache = createResourceCache({ max: 3, maxAgeMs: 60_000 })
    cache.write('/waits', 1, 0)
    cache.write('/waits', 2, 5)
    expect(cache.read('/waits', 6)).toBe(2)
  })

  it('forgets an answer older than its age limit, so a page left long ago loads afresh', () => {
    const cache = createResourceCache({ max: 3, maxAgeMs: 1000 })
    cache.write('/items', 'old', 0)
    expect(cache.read('/items', 1000)).toBe('old')
    expect(cache.read('/items', 1001)).toBeNull()
  })

  it('holds at most `max` paths and drops the one used longest ago', () => {
    const cache = createResourceCache({ max: 2, maxAgeMs: 60_000 })
    cache.write('/a', 'a', 0)
    cache.write('/b', 'b', 1)
    expect(cache.read('/a', 2)).toBe('a')
    cache.write('/c', 'c', 3)
    expect(cache.read('/b', 4)).toBeNull()
    expect(cache.read('/a', 4)).toBe('a')
    expect(cache.read('/c', 4)).toBe('c')
    expect(cache.size()).toBe(2)
  })
})

describe('what a page shows for its path', () => {
  const cache = createResourceCache({ max: 5, maxAgeMs: 60_000 })
  cache.write('/item?id=b', 'cached b', 0)

  it('shows its own last answer and error while it stays on the same path', () => {
    expect(shownFor({ path: '/item?id=a', data: 'a', error: 'down' }, '/item?id=a', cache, 1)).toEqual({ data: 'a', error: 'down' })
  })

  it('shows the cached answer of a path at once, before its own first answer comes', () => {
    expect(shownFor({ path: '/item?id=a', data: 'a', error: 'down' }, '/item?id=b', cache, 1)).toEqual({ data: 'cached b', error: null })
    expect(shownFor({ path: '/item?id=c', data: null, error: null }, '/item?id=c', cache, 1)).toEqual({ data: null, error: null })
  })

  it('shows nothing without a path', () => {
    expect(shownFor({ path: '/item?id=b', data: 'b', error: null }, null, cache, 1)).toEqual({ data: null, error: null })
  })
})
