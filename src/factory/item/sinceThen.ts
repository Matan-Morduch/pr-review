import type { StackRow } from '../itemTypes'

// A message stays as it was written, so what it says about a PR can be out of date.
export const sinceThen = (text: string, at: string, rows: readonly Pick<StackRow, 'number' | 'mergedAt'>[]): string => {
  const named = new Set([...text.matchAll(/#(\d+)\b/g)].map((found) => Number(found[1])))
  const merged = rows.filter((row) => row.number !== null && named.has(row.number) && row.mergedAt && Date.parse(row.mergedAt) > Date.parse(at)).map((row) => `#${row.number}`)
  if (merged.length === 0) return ''
  return `Since then ${merged.length === 1 ? merged[0] : `${merged.slice(0, -1).join(', ')} and ${merged.at(-1)}`} ${merged.length === 1 ? 'was' : 'were'} merged.`
}
