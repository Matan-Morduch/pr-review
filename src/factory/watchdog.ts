export interface WatchedTimer {
  name: string
  label: string
  everyMs: number
  running: boolean
  startedAt: string | null
  lastAt: string | null
  // When a tick that is still not finished began. A hung tick blocks its own next ones while the clock goes on ticking.
  busySince?: string | null
}

export interface MissedTimer {
  name: string
  label: string
  missed: number
  since: string
}

const MISSED_TICKS = 3
// Short timers miss ticks whenever one call is slow; that is not news.
const AT_LEAST_MS = 3 * 60_000

export const missedTimers = (timers: readonly WatchedTimer[], now: number): MissedTimer[] =>
  timers.flatMap((timer) => {
    if (!timer.running) return []
    const last = [timer.startedAt, timer.lastAt].filter((at): at is string => at !== null).sort().at(-1)
    const since = timer.busySince ?? last
    if (!since) return []
    const quiet = now - Date.parse(since)
    const missed = Math.floor(quiet / timer.everyMs)
    return missed >= MISSED_TICKS && quiet >= AT_LEAST_MS ? [{ name: timer.name, label: timer.label, missed, since }] : []
  })

export const missedText = ({ label, missed }: MissedTimer): string => `${label} timer missed ${missed} ticks`
