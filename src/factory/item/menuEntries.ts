import type { WorkKindName } from '../itemTypes'

export interface MenuEntry {
  id: string
  label: string
  href?: string
  run?: () => unknown
}

// In this order. Fix it now and End the hold can be missing from the Next line, and work stands still without them.
const ON_TOP = ['fix', 'end-hold', 'run', 'decisions', 'docs', 'history', 'rename', 'pin', 'close']
const FITS = 8

// What the ⋯ menu shows at once, and what waits behind More.
export const splitMenu = <T extends { id: string }>(kind: WorkKindName, entries: readonly T[]): { shown: T[]; more: T[] } => {
  if (kind !== 'feature' && entries.length <= FITS) return { shown: [...entries], more: [] }
  return {
    shown: ON_TOP.flatMap((id) => entries.filter((entry) => entry.id === id)),
    more: entries.filter((entry) => !ON_TOP.includes(entry.id)),
  }
}
