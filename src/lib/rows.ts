import type { DiffLine, Hunk } from './diff'

export type Row =
  | { type: 'hunk'; hunkIdx: number; header: string; viewedCount: number; viewedChanges: number; expanded: boolean }
  | { type: 'line'; hunkIdx: number; line: DiffLine; viewed: boolean }
  | { type: 'fold'; hunkIdx: number; count: number; header: string | null }

export const buildRows = (
  hunks: Hunk[],
  viewed: ReadonlySet<string>,
  expandedHunks: ReadonlySet<number>,
): Row[] => {
  const rows: Row[] = []
  hunks.forEach((hunk, hunkIdx) => {
    const viewedLines = hunk.lines.filter((line) => viewed.has(line.key))
    const viewedCount = viewedLines.length
    const viewedChanges = viewedLines.filter((line) => line.kind !== 'ctx').length
    const expanded = expandedHunks.has(hunkIdx)
    if (!expanded && viewedCount === hunk.lines.length && viewedCount > 0) {
      rows.push({ type: 'fold', hunkIdx, count: viewedChanges, header: hunk.header })
      return
    }
    rows.push({ type: 'hunk', hunkIdx, header: hunk.header, viewedCount, viewedChanges, expanded })
    let run = 0
    let runChanges = 0
    const flush = () => {
      if (run > 0) rows.push({ type: 'fold', hunkIdx, count: runChanges, header: null })
      run = 0
      runChanges = 0
    }
    for (const line of hunk.lines) {
      const isViewed = viewed.has(line.key)
      if (isViewed && !expanded) {
        run++
        if (line.kind !== 'ctx') runChanges++
        continue
      }
      flush()
      rows.push({ type: 'line', hunkIdx, line, viewed: isViewed })
    }
    flush()
  })
  return rows
}

export const contextToFold = (
  hunks: Hunk[],
  viewed: ReadonlySet<string>,
  unmarkable: ReadonlySet<string>,
  hidden: ReadonlySet<string>,
): Set<string> => {
  const folded = new Set<string>()
  if (unmarkable.size === 0) return folded
  for (const { lines } of hunks) {
    let start = 0
    while (start < lines.length) {
      if (!unmarkable.has(lines[start].key)) {
        start++
        continue
      }
      let end = start
      while (end < lines.length && unmarkable.has(lines[end].key)) end++
      const neighbours = [lines[start - 1], lines[end]].filter((line) => line !== undefined)
      const besideViewedOnly = neighbours.length > 0 && neighbours.every((line) => viewed.has(line.key))
      for (const line of lines.slice(start, end)) if (besideViewedOnly || hidden.has(line.key)) folded.add(line.key)
      start = end
    }
  }
  return folded
}

export const unmarkableRunOf = (hunks: Hunk[], unmarkable: ReadonlySet<string>, key: string): string[] => {
  for (const { lines } of hunks) {
    const at = lines.findIndex((line) => line.key === key)
    if (at < 0) continue
    let start = at
    let end = at
    while (start > 0 && unmarkable.has(lines[start - 1].key)) start--
    while (end < lines.length && unmarkable.has(lines[end].key)) end++
    return lines.slice(start, end).map((line) => line.key)
  }
  return []
}
