// The selected row of the Inbox after the list changed: the same row, or when it left (cleared, snoozed, answered) the one that took its place.
export const stayAt = (before: readonly string[], after: readonly string[], at: string | null): string | null => {
  if (at === null) return null
  const left = new Set(after)
  if (left.has(at)) return at
  const position = before.indexOf(at)
  if (position < 0) return null
  return before.slice(position + 1).find((key) => left.has(key)) ?? [...before.slice(0, position)].reverse().find((key) => left.has(key)) ?? null
}
