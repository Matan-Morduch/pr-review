import { describe, expect, it } from 'vitest'
import type { DiffLine, Hunk } from './diff'
import { buildRows, contextToFold, unmarkableRunOf } from './rows'

const line = (key: string, idx: number): DiffLine => ({ idx, kind: key.startsWith('c') ? 'ctx' : 'add', text: key, oldNo: null, newNo: idx + 1, key })
const hunk = (...keys: string[]): Hunk => ({ header: '@@', lines: keys.map(line) })

describe('context that cannot be marked', () => {
  const hunks = [hunk('c1', 'c2', 'a1', 'c3', 'a2', 'c4'), hunk('c5', 'c6')]
  const unmarkable = new Set(['c1', 'c2', 'c3', 'c4', 'c5', 'c6'])

  it('folds only next to viewed lines', () => {
    expect([...contextToFold(hunks, new Set(), unmarkable, new Set())]).toEqual([])
    expect([...contextToFold(hunks, new Set(['a1']), unmarkable, new Set())]).toEqual(['c1', 'c2'])
    expect([...contextToFold(hunks, new Set(['a1', 'a2']), unmarkable, new Set())]).toEqual(['c1', 'c2', 'c3', 'c4'])
  })

  it('folds what was hidden by hand, also in a hunk with nothing to mark', () => {
    expect([...contextToFold(hunks, new Set(), unmarkable, new Set(['c5', 'c6', 'c3']))]).toEqual(['c3', 'c5', 'c6'])
    expect(unmarkableRunOf(hunks, unmarkable, 'c2')).toEqual(['c1', 'c2'])
    expect(unmarkableRunOf(hunks, unmarkable, 'c6')).toEqual(['c5', 'c6'])
    expect(unmarkableRunOf(hunks, unmarkable, 'nope')).toEqual([])
  })

  it('turns a fully viewed hunk with its context into one fold', () => {
    const viewed = new Set(['a1', 'a2'])
    const rows = buildRows(hunks, new Set([...viewed, ...contextToFold(hunks, viewed, unmarkable, new Set())]), new Set())
    expect(rows.map((row) => row.type)).toEqual(['fold', 'hunk', 'line', 'line'])
  })
})
