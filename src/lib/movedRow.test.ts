import { describe, expect, it } from 'vitest'
import { createMovedRow, SETTLE_MS } from './movedRow'

const at = (row: string | null, x = 10) => ({ x, y: 20, row })

describe('a row that slides under the mouse', () => {
  it('blocks the click for a moment', () => {
    let now = 0
    const moved = createMovedRow(() => now)
    moved.at(at('a'))
    expect(moved.isFresh()).toBe(false)
    moved.at(at('b'))
    expect(moved.isFresh()).toBe(true)
    now = SETTLE_MS
    expect(moved.isFresh()).toBe(false)
  })
  it('lets the click through once you moved the mouse yourself', () => {
    const moved = createMovedRow(() => 0)
    moved.at(at('a'))
    moved.at(at('b'))
    moved.at(at('c', 50))
    expect(moved.isFresh()).toBe(false)
  })
  it('is not one you moved to, scrolled to, or the same one', () => {
    const moved = createMovedRow(() => 0)
    moved.at(at('a'))
    moved.at(at('a'))
    moved.at(at('b', 11))
    moved.scrolled()
    moved.at(at('c', 11))
    moved.at(at(null, 11))
    moved.at(at('d', 11))
    expect(moved.isFresh()).toBe(false)
  })
})
