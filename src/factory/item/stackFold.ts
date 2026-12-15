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
