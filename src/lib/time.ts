const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'} ago`

export const timeAgo = (iso: string, now: number = Date.now()): string => {
  const then = new Date(iso)
  const elapsed = now - then.getTime()
  if (elapsed < MINUTE) return 'now'
  if (elapsed < HOUR) return plural(Math.floor(elapsed / MINUTE), 'minute')
  if (elapsed < DAY) return plural(Math.floor(elapsed / HOUR), 'hour')
  if (elapsed < 2 * DAY) return 'yesterday'
  if (elapsed < 30 * DAY) return plural(Math.floor(elapsed / DAY), 'day')
  return `on ${then.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
}
