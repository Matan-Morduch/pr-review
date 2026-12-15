import { describe, expect, it } from 'vitest'
import { readLooked, saveLooked } from './looked'

const memory = (): Storage => {
  const kept = new Map<string, string>()
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value), removeItem: (key) => void kept.delete(key), clear: () => kept.clear(), key: () => null, get length() { return kept.size } }
}

describe('when you last looked at an item', () => {
  it('is kept per item', () => {
    const storage = memory()
    expect(readLooked(storage, 'feature:A-1')).toBeNull()
    saveLooked(storage, 'feature:A-1', '2026-12-15T10:00:00.000Z')
    saveLooked(storage, 'feature:B-2', '2026-12-14T10:00:00.000Z')
    expect(readLooked(storage, 'feature:A-1')).toBe('2026-12-15T10:00:00.000Z')
    expect(readLooked(storage, 'feature:B-2')).toBe('2026-12-14T10:00:00.000Z')
  })
  it('survives a broken or full storage', () => {
    const storage = memory()
    storage.setItem('pr-review.item-looked', '{not json')
    expect(readLooked(storage, 'feature:A-1')).toBeNull()
    const full = { ...memory(), getItem: () => null, setItem: () => { throw new Error('full') } } as Storage
    expect(() => saveLooked(full, 'feature:A-1', '2026-12-15T10:00:00.000Z')).not.toThrow()
  })
})
