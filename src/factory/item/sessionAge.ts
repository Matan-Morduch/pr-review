const DAY = 24 * 60 * 60_000

// How long the session has been going: "3 hours old", and for an old one its first day.
export const sessionAge = (since: string, now: number = Date.now()): string => {
  const elapsed = now - Date.parse(since)
  const many = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'} old`
  if (!(elapsed >= 60_000)) return 'just started'
  if (elapsed < 60 * 60_000) return many(Math.floor(elapsed / 60_000), 'minute')
  if (elapsed < DAY) return many(Math.floor(elapsed / (60 * 60_000)), 'hour')
  if (elapsed < 30 * DAY) return many(Math.floor(elapsed / DAY), 'day')
  return `since ${new Date(since).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
}
