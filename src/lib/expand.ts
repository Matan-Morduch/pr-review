import type { Hunk } from './diff'

export interface PieceBounds {
  newStart: number | null
  oldStart: number | null
  newEnd: number | null
  oldEnd: number | null
}

export interface ExtraLine {
  newNo: number
  oldNo: number | null
  text: string
}

export const EXPAND_STEP = 20

export const boundsOf = (hunk: Hunk): PieceBounds => ({
  newStart: hunk.lines.find((line) => line.newNo !== null)?.newNo ?? null,
  oldStart: hunk.lines.find((line) => line.oldNo !== null)?.oldNo ?? null,
  newEnd: hunk.lines.findLast((line) => line.newNo !== null)?.newNo ?? null,
  oldEnd: hunk.lines.findLast((line) => line.oldNo !== null)?.oldNo ?? null,
})

export const roomAbove = (bounds: PieceBounds, floorNew: number): number =>
  bounds.newStart === null ? 0 : Math.max(0, bounds.newStart - 1 - floorNew)

export const roomBelow = (bounds: PieceBounds, ceilingNew: number): number =>
  bounds.newEnd === null ? 0 : Math.max(0, ceilingNew - 1 - bounds.newEnd)

export const extraAbove = (bounds: PieceBounds, count: number, floorNew: number, source: string[]): ExtraLine[] => {
  const { newStart, oldStart } = bounds
  if (newStart === null) return []
  const shown = Math.min(count, roomAbove(bounds, floorNew))
  return Array.from({ length: shown }, (_, position) => {
    const newNo = newStart - shown + position
    return { newNo, oldNo: oldStart === null ? null : oldStart - (newStart - newNo), text: source[newNo - 1] ?? '' }
  })
}

export const extraBelow = (bounds: PieceBounds, count: number, ceilingNew: number, source: string[]): ExtraLine[] => {
  const { newEnd, oldEnd } = bounds
  if (newEnd === null) return []
  const shown = Math.min(count, roomBelow(bounds, Math.min(ceilingNew, source.length + 1)))
  return Array.from({ length: shown }, (_, position) => {
    const newNo = newEnd + 1 + position
    return { newNo, oldNo: oldEnd === null ? null : oldEnd + 1 + position, text: source[newNo - 1] ?? '' }
  })
}
