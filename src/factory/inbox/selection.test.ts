import { describe, expect, it } from 'vitest'
import { stayAt } from './selection'

describe('stayAt', () => {
  it('keeps a row that is still there, also when it moved', () => {
    expect(stayAt(['a', 'b', 'c'], ['c', 'b'], 'b')).toBe('b')
  })
  it('goes to the row that took the place of the one that left', () => {
    expect(stayAt(['a', 'b', 'c', 'd'], ['a', 'c', 'd'], 'b')).toBe('c')
  })
  it('skips rows that left with it', () => {
    expect(stayAt(['a', 'b', 'c', 'd'], ['a', 'd'], 'b')).toBe('d')
  })
  it('goes up when the last row left', () => {
    expect(stayAt(['a', 'b', 'c'], ['a', 'b'], 'c')).toBe('b')
  })
  it('is nothing when nothing is left or nothing was picked', () => {
    expect(stayAt(['a'], [], 'a')).toBeNull()
    expect(stayAt(['a', 'b'], ['a', 'b'], null)).toBeNull()
  })
  it('is nothing for a row it never saw', () => {
    expect(stayAt(['a', 'b'], ['a', 'b'], 'x')).toBeNull()
  })
})
