import { describe, expect, it } from 'vitest'
import type { DiffLine } from './diff'
import { sideRuns } from './highlight'

const line = (idx: number, kind: DiffLine['kind'], oldNo: number | null, newNo: number | null): DiffLine => ({ idx, kind, text: '', oldNo, newNo, key: String(idx) })

describe('colouring a diff in pieces that really follow each other', () => {
  const lines = [
    line(0, 'ctx', 206, 206),
    line(1, 'ctx', 207, 207),
    line(2, 'del', 208, null),
    line(3, 'add', null, 208),
    line(4, 'add', null, 209),
    line(5, 'ctx', 209, 210),
    line(6, 'add', null, 226),
    line(7, 'add', null, 227),
  ]

  it('the new side breaks where its line numbers jump', () => {
    expect(sideRuns(lines, 'new').map((run) => run.map((entry) => entry.idx))).toEqual([
      [0, 1, 3, 4, 5],
      [6, 7],
    ])
  })

  it('the old side keeps the unchanged lines around a removed line, so it is coloured in its code', () => {
    expect(sideRuns(lines, 'old').map((run) => run.map((entry) => entry.idx))).toEqual([[0, 1, 2, 5]])
  })
})

// Shiki gives up on a line after 500 ms, which a busy machine reaches.
const NO_TIME_LIMIT = 0

describe('real colouring across a gap', () => {
  it('a piece after a gap is coloured on its own, not inside the open brace of the piece before it', async () => {
    const { highlightLines } = await import('./highlight')
    const go = (idx: number, newNo: number, text: string): DiffLine => ({ idx, kind: 'add', text, oldNo: null, newNo, key: String(idx) })
    const html = await highlightLines(
      [go(0, 10, 'func a() {'), go(1, 11, '\tbody := `start of a raw string'), go(2, 40, 'func b() {'), go(3, 41, '\tx := map[string]*string{}'), go(4, 42, '}')],
      'go',
      NO_TIME_LIMIT,
    )
    expect(html.get(3)).toMatch(/<span style="color:[^"]+">map<\/span>/)
  }, 20000)
})

describe('colouring that runs out of time', () => {
  const TINY_TIME_LIMIT = 1
  const json = (idx: number, text: string): DiffLine => ({ idx, kind: 'add', text, oldNo: null, newNo: idx + 1, key: String(idx) })
  const huge = JSON.stringify(Array.from({ length: 3000 }, (_, i) => ({ k: i, v: 'x'.repeat(20), n: [1, 2, { a: '<b>' }] })))
  const textOf = (html: string | undefined) => (html ?? '').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

  it('never throws, keeps every line readable, and still colours the lines before the slow one', async () => {
    const { highlightLines } = await import('./highlight')
    const lines = [json(0, '{"a": 1,'), json(1, huge), json(2, '"b": 2}')]
    const html = await highlightLines(lines, 'json', TINY_TIME_LIMIT)
    expect(lines.map((line) => textOf(html.get(line.idx)))).toEqual(lines.map((line) => line.text))
    expect(html.get(0)).toMatch(/<span style="color:[^"]+">/)
  }, 20000)
})
