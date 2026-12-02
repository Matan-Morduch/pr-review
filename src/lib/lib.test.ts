import { describe, expect, it } from 'vitest'
import { parsePatch } from './diff'
import { parsePrRef } from './prRef'
import { buildRows } from './rows'
import { fromWire, autoViewedKeys, progressOf, setViewed, toWire, WHOLE_FILE_KEY } from './viewed'

const PATCH = [
  '@@ -1,4 +1,5 @@ func main() {',
  ' a',
  '-b',
  '+B',
  '+c',
  ' }',
  '\\ No newline at end of file',
  '@@ -20,2 +21,2 @@',
  ' x',
  ' }',
].join('\n')

describe('parsePrRef', () => {
  it('reads a bare number against the default repo', () => {
    expect(parsePrRef(' 123 ', 'acme/mono')).toEqual({ owner: 'acme', repo: 'mono', number: 123 })
    expect(parsePrRef('#7', 'acme/mono')).toEqual({ owner: 'acme', repo: 'mono', number: 7 })
  })

  it('reads owner/repo#n and PR urls', () => {
    expect(parsePrRef('a-b/c.d#9', 'x/y')).toEqual({ owner: 'a-b', repo: 'c.d', number: 9 })
    expect(parsePrRef('https://github.com/o/r/pull/42/files#diff-1', 'x/y')).toEqual({
      owner: 'o',
      repo: 'r',
      number: 42,
    })
  })

  it('rejects anything else', () => {
    expect(parsePrRef('', 'x/y')).toBeNull()
    expect(parsePrRef('abc', 'x/y')).toBeNull()
    expect(parsePrRef('0', 'x/y')).toBeNull()
    expect(parsePrRef('../..#1', 'x/y')).toBeNull()
    expect(parsePrRef('https://evil.com/o/r/pull/1', 'x/y')).toBeNull()
    expect(parsePrRef('o/r/extra#1', 'x/y')).toBeNull()
  })
})

describe('parsePatch', () => {
  const { hunks, lines } = parsePatch(PATCH)

  it('splits hunks and numbers lines', () => {
    expect(hunks.map((hunk) => hunk.lines.length)).toEqual([5, 2])
    expect(lines.map((line) => [line.kind, line.oldNo, line.newNo])).toEqual([
      ['ctx', 1, 1],
      ['del', 2, null],
      ['add', null, 2],
      ['add', null, 3],
      ['ctx', 3, 4],
      ['ctx', 20, 21],
      ['ctx', 21, 22],
    ])
    expect(lines.map((line) => line.idx)).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it('gives every line a unique key, including repeated text', () => {
    expect(new Set(lines.map((line) => line.key)).size).toBe(lines.length)
    const twice = parsePatch('@@ -1,3 +1,3 @@\n }\n }\n }')
    expect(new Set(twice.lines.map((line) => line.key)).size).toBe(3)
  })

  it('keeps keys of untouched lines when another hunk changes', () => {
    const changed = parsePatch(PATCH.replace(' x\n }', ' x\n+new\n }'))
    const before = lines.slice(0, 5).map((line) => line.key)
    expect(changed.lines.slice(0, 5).map((line) => line.key)).toEqual(before)
    expect(lines.map((line) => line.key)).not.toContain(changed.lines[6].key)
  })
})

describe('buildRows', () => {
  const { hunks, lines } = parsePatch(PATCH)
  const keys = (...idxs: number[]) => new Set(idxs.map((idx) => lines[idx].key))
  const shape = (viewed: Set<string>, expanded: number[] = []) =>
    buildRows(hunks, viewed, new Set(expanded)).map((row) => (row.type === 'fold' ? `fold${row.count}` : row.type))

  it('shows everything when nothing is viewed', () => {
    expect(shape(new Set())).toEqual(['hunk', 'line', 'line', 'line', 'line', 'line', 'hunk', 'line', 'line'])
  })

  it('folds each run of viewed lines and counts only the changed ones', () => {
    expect(shape(keys(1, 2, 4))).toEqual(['hunk', 'line', 'fold2', 'line', 'fold0', 'hunk', 'line', 'line'])
  })

  it('folds a fully viewed hunk into one row carrying its header', () => {
    const rows = buildRows(hunks, keys(5, 6), new Set())
    expect(rows[rows.length - 1]).toEqual({ type: 'fold', hunkIdx: 1, count: 0, header: '@@ -20,2 +21,2 @@' })
  })

  it('shows viewed lines of an expanded hunk', () => {
    const rows = buildRows(hunks, keys(5, 6), new Set([1]))
    expect(rows.slice(-3).map((row) => row.type === 'line' && row.viewed)).toEqual([false, true, true])
  })
})

describe('viewed state', () => {
  const { lines } = parsePatch(PATCH)

  it('marks, unmarks and counts progress in changed lines only', () => {
    const marked = setViewed({}, 'a.go', [lines[0].key, lines[1].key], true)
    expect(progressOf(lines, marked['a.go'])).toEqual({ total: 3, done: 1 })
    const unmarked = setViewed(marked, 'a.go', [lines[1].key], false)
    expect(progressOf(lines, unmarked['a.go'])).toEqual({ total: 3, done: 0 })
    expect(progressOf(lines, marked['a.go']).done).toBe(1)
  })

  describe('autoViewedKeys', () => {
    const parsed = parsePatch(PATCH)
    const noisy = parsePatch(['@@ -1,4 +1,5 @@', ' a', '+', '+x', ' )', ' ', '-y'].join('\n'))
    const keysOf = (diff: typeof parsed, ...idxs: number[]) => idxs.map((idx) => diff.lines[idx].key)
    const auto = (diff: typeof parsed, viewedIdxs: number[], triggerIdxs: number[]) =>
      autoViewedKeys(diff, new Set(keysOf(diff, ...viewedIdxs)), new Set(keysOf(diff, ...triggerIdxs)))

    it('folds context touching the change just viewed, up to the next unviewed change', () => {
      expect(auto(parsed, [1], [1])).toEqual(keysOf(parsed, 0))
      expect(auto(parsed, [3], [3])).toEqual(keysOf(parsed, 4))
    })

    it('treats blank-only changed lines as context', () => {
      expect(auto(noisy, [2], [2])).toEqual(keysOf(noisy, 0, 1, 3, 4))
    })

    it('does nothing when only context or blank lines were marked', () => {
      expect(auto(parsed, [0], [0])).toEqual([])
      expect(auto(noisy, [1], [1])).toEqual([])
    })

    it('leaves context alone when the viewed change is not part of this action', () => {
      expect(auto(parsed, [1, 2], [2])).toEqual([])
    })

    it('completes the file once every non-blank change is viewed', () => {
      expect(auto(parsed, [1, 2, 3], [3])).toEqual(keysOf(parsed, 0, 4, 5, 6))
      expect(auto(noisy, [2, 5], [5])).toEqual(keysOf(noisy, 0, 1, 3, 4))
    })

    it('completes a file whose only changes are blank lines once those are viewed', () => {
      const blank = parsePatch('@@ -1 +1,2 @@\n a\n+')
      expect(auto(blank, [1], [1])).toEqual(keysOf(blank, 0))
      expect(auto(blank, [0], [0])).toEqual([])
    })

    it('has nothing to add for a file without a patch', () => {
      expect(autoViewedKeys(parsePatch(''), new Set(), new Set())).toEqual([])
    })
  })

  it('treats a file without a patch as one unit', () => {
    expect(progressOf([], new Set())).toEqual({ total: 1, done: 0 })
    expect(progressOf([], new Set([WHOLE_FILE_KEY]))).toEqual({ total: 1, done: 1 })
  })

  it('round-trips through the wire format and drops empty files', () => {
    const state = setViewed(setViewed({}, 'a', ['k'], true), 'b', [], true)
    expect(toWire(state)).toEqual({ a: ['k'] })
    expect(toWire(fromWire({ a: ['k'] }))).toEqual({ a: ['k'] })
  })
})
