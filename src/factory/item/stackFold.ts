import type { StackRow } from '../itemTypes'

export interface StackFold {
  merged: StackRow[]
  open: StackRow[]
  summary: string | null
}

export const foldStack = (rows: readonly StackRow[]): StackFold => {
  const merged = rows.filter((row) => row.status === 'merged')
  const open = rows.filter((row) => row.status !== 'merged')
  if (merged.length === 0) return { merged, open, summary: null }
  return { merged, open, summary: `${merged.length} merged${merged.every((row) => row.checked === true) ? ' · all checked on demo' : ''}` }
}

// Opened by hand it stays open until one more PR merges: then the list is long for a new reason and starts closed again.
export const keptStackOpen = (merged: number): string => `open:${merged}`
export const isStackOpen = (kept: string, merged: number): boolean => kept === keptStackOpen(merged)
