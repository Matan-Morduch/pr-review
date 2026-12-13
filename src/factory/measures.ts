import type { AppEvent } from './events'

export interface Measures {
  since: string | null
  clicksPerPr: number | null
  mergedPrs: number
  blockedWaitMs: number | null
  doubleRuns: number
  runs: number
  cost: number
  costPerMergedPr: number | null
  demoChecks: number
  demoFailed: number
}

export const median = (values: number[]): number | null => {
  if (values.length === 0) return null
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

const numberOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

export const measuresOf = (events: AppEvent[], from: string, to: string): Measures => {
  const inside = (event: AppEvent) => event.at >= from && event.at < to
  const merged = new Set(events.filter((event) => event.type === 'merge.merged' && inside(event) && event.pr).map((event) => event.pr as string))
  const clicks = new Map<string, number>()
  const entered = new Map<string, number>()
  const waits: number[] = []
  for (const event of events) {
    if (event.type === 'clicks' && event.pr && merged.has(event.pr)) clicks.set(event.pr, (clicks.get(event.pr) ?? 0) + numberOf(event.data?.count))
    const key = event.data?.key
    if (event.type === 'blocked.entered' && typeof key === 'string') entered.set(key, Date.parse(event.at))
    if (event.type === 'blocked.left' && typeof key === 'string') {
      const start = entered.get(key)
      if (start !== undefined && inside(event)) waits.push(Date.parse(event.at) - start)
      entered.delete(key)
    }
  }
  const finished = events.filter((event) => event.type === 'run.finished' && inside(event))
  const cost = finished.reduce((sum, event) => sum + numberOf(event.data?.cost), 0)
  const checks = events.filter((event) => event.type === 'job.done' && inside(event) && typeof event.data?.fixed === 'boolean')
  return {
    since: events[0]?.at ?? null,
    clicksPerPr: median([...clicks.values()]),
    mergedPrs: merged.size,
    blockedWaitMs: median(waits),
    doubleRuns: events.filter((event) => event.type === 'run.double' && inside(event)).length,
    runs: finished.length,
    cost,
    costPerMergedPr: merged.size > 0 ? cost / merged.size : null,
    demoChecks: checks.length,
    demoFailed: checks.filter((event) => event.data?.fixed === false).length,
  }
}
