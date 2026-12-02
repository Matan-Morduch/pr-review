import type { DiffLine, Hunk, ParsedDiff } from '../lib/diff'
import { anchorsOf, isSourceKey, scopeDiff, sourceKey } from './sections'

export const SOURCE_IDX = 10_000_000

export interface StepFile {
  diff: ParsedDiff
  again: ReadonlySet<string>
  waitsForSource: boolean
}

const NO_DIFF: ParsedDiff = { hunks: [], lines: [] }

const firstNew = (lines: DiffLine[]) => lines.find((line) => line.newNo !== null)?.newNo ?? null
const lastNew = (lines: DiffLine[]) => lines.findLast((line) => line.newNo !== null)?.newNo ?? null

const anchorOf = (piece: Hunk, diff: ParsedDiff): number => {
  const own = firstNew(piece.lines)
  if (own !== null) return own
  const lastIdx = piece.lines[piece.lines.length - 1]?.idx ?? -1
  return diff.lines.find((line) => line.idx > lastIdx && line.newNo !== null)?.newNo ?? Number.MAX_SAFE_INTEGER
}

const runsOf = (numbers: number[], source: string[]): Hunk[] => {
  const runs: Hunk[] = []
  let previous: number | null = null
  for (const newNo of numbers) {
    const line: DiffLine = { idx: SOURCE_IDX + newNo, kind: 'ctx', text: source[newNo - 1] ?? '', oldNo: null, newNo, key: sourceKey(newNo) }
    if (previous !== null && newNo === previous + 1) runs[runs.length - 1].lines.push(line)
    else runs.push({ header: '', lines: [line] })
    previous = newNo
  }
  return runs
}

const rangeHeader = (lines: DiffLine[]) => {
  const first = firstNew(lines)
  const last = lastNew(lines)
  return first === last ? `line ${first}` : `lines ${first}–${last}`
}

export const stepFile = (
  diff: ParsedDiff | undefined,
  keys: string[],
  contextNumbers: ReadonlySet<number> | undefined,
  source: string[] | null,
): StepFile => {
  const whole = diff ?? NO_DIFF
  if (!contextNumbers || contextNumbers.size === 0) return { diff: scopeDiff(whole, new Set(keys)), again: new Set(), waitsForSource: false }

  const own = new Set(keys)
  const seenAgain = whole.hunks.flatMap((hunk) => {
    const anchors = anchorsOf(hunk)
    return hunk.lines.filter((line, position) => {
      const at = anchors[position]
      return !own.has(line.key) && at !== null && contextNumbers.has(at)
    })
  })
  const base = scopeDiff(whole, new Set([...keys, ...seenAgain.map((line) => line.key)]))
  const inDiff = new Set(whole.lines.map((line) => line.newNo))
  const outside = [...contextNumbers].filter((newNo) => !inDiff.has(newNo)).sort((a, b) => a - b)
  const runs = source ? runsOf(outside.filter((newNo) => newNo >= 1 && newNo <= source.length), source) : []

  const pieces = [
    ...base.hunks.map((hunk, position) => ({ hunk, anchor: anchorOf(hunk, whole), position })),
    ...runs.map((hunk, position) => ({ hunk, anchor: firstNew(hunk.lines) ?? 0, position: base.hunks.length + position })),
  ].sort((a, b) => a.anchor - b.anchor || a.position - b.position)

  const hunks: Hunk[] = []
  for (const { hunk } of pieces) {
    const previous = hunks[hunks.length - 1]
    const previousEnd = previous ? lastNew(previous.lines) : null
    const start = firstNew(hunk.lines)
    if (previous && !hunk.gapBefore && previousEnd !== null && start !== null && previousEnd + 1 === start) {
      previous.lines.push(...hunk.lines)
      previous.joinsNext = hunk.joinsNext
      continue
    }
    hunks.push({ ...hunk, lines: [...hunk.lines] })
  }
  for (const hunk of hunks) {
    if (hunk.header === '' || isSourceKey(hunk.lines[0]?.key ?? '')) hunk.header = rangeHeader(hunk.lines)
  }

  const lines = hunks.flatMap((hunk) => hunk.lines)
  return {
    diff: { hunks, lines },
    again: new Set([...seenAgain.map((line) => line.key), ...lines.filter((line) => isSourceKey(line.key)).map((line) => line.key)]),
    waitsForSource: source === null && outside.length > 0,
  }
}
