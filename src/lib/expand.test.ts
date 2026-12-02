import { describe, expect, it } from 'vitest'
import { parsePatch } from './diff'
import { boundsOf, extraAbove, extraBelow, roomAbove, roomBelow } from './expand'

const source = Array.from({ length: 60 }, (_, position) => `line ${position + 1}`)
const hunk = parsePatch(['@@ -44,3 +44,5 @@', '+', '+added', ' )', ' ', '-old'].join('\n')).hunks[0]
const bounds = boundsOf(hunk)

describe('expanding context', () => {
  it('finds the first and last line numbers of a piece on both sides', () => {
    expect(bounds).toEqual({ newStart: 44, oldStart: 44, newEnd: 47, oldEnd: 46 })
    expect(boundsOf(parsePatch('@@ -5,2 +4,0 @@\n-a\n-b').hunks[0])).toEqual({
      newStart: null,
      oldStart: 5,
      newEnd: null,
      oldEnd: 6,
    })
  })

  it('reads lines above, numbered on both sides, stopping at the floor', () => {
    expect(extraAbove(bounds, 2, 0, source)).toEqual([
      { newNo: 42, oldNo: 42, text: 'line 42' },
      { newNo: 43, oldNo: 43, text: 'line 43' },
    ])
    expect(extraAbove(bounds, 20, 41, source).map((line) => line.newNo)).toEqual([42, 43])
    expect(roomAbove(bounds, 41)).toBe(2)
    expect(roomAbove(bounds, 43)).toBe(0)
  })

  it('reads lines below, stopping at the ceiling and at the end of the file', () => {
    expect(extraBelow(bounds, 2, 1000, source)).toEqual([
      { newNo: 48, oldNo: 47, text: 'line 48' },
      { newNo: 49, oldNo: 48, text: 'line 49' },
    ])
    expect(extraBelow(bounds, 20, 50, source).map((line) => line.newNo)).toEqual([48, 49])
    expect(extraBelow(bounds, 100, 1000, source)).toHaveLength(13)
    expect(roomBelow(bounds, 48)).toBe(0)
  })

  it('has nothing to show around a piece with no new-side lines', () => {
    const removedOnly = boundsOf(parsePatch('@@ -5,2 +4,0 @@\n-a\n-b').hunks[0])
    expect(extraAbove(removedOnly, 5, 0, source)).toEqual([])
    expect(extraBelow(removedOnly, 5, 1000, source)).toEqual([])
  })
})
