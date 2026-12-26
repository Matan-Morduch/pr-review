import { AUTOPILOT_BAD, PROPOSAL_ACCEPTED, PROPOSAL_DISMISSED } from './autopilotRecord'
import type { AppEvent } from './events'
import { runCosts } from './runCost'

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
  // From the day the ticket was made to its merge, the middle one.
  leadMs: number | null
  proposals: { accepted: number; offered: number; reopened: number; reverted: number }
}

export interface MergedTicket {
  createdAt: string
  mergedAt: string
}

export const median = (values: number[]): number | null => {
  if (values.length === 0) return null
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

const numberOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

const countIn = (event: AppEvent) => Math.max(1, numberOf(event.data?.count))

export const measuresOf = (events: AppEvent[], from: string, to: string, merges: readonly MergedTicket[] = []): Measures => {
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
  // Over all events: what a session spent before this period is not part of it.
  const costs = runCosts(events)
  const cost = finished.reduce((sum, event) => sum + (costs.get(event) ?? 0), 0)
  const checks = events.filter((event) => event.type === 'job.done' && inside(event) && typeof event.data?.fixed === 'boolean')
  const sum = (type: string, why?: string) => events.filter((event) => event.type === type && inside(event) && (why === undefined || event.data?.why === why)).reduce((total, event) => total + (why === undefined ? countIn(event) : 1), 0)
  const accepted = sum(PROPOSAL_ACCEPTED)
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
    leadMs: median(merges.filter((merge) => merge.mergedAt >= from && merge.mergedAt < to && merge.createdAt <= merge.mergedAt).map((merge) => Date.parse(merge.mergedAt) - Date.parse(merge.createdAt))),
    proposals: { accepted, offered: accepted + sum(PROPOSAL_DISMISSED), reopened: sum(AUTOPILOT_BAD, 'reopened'), reverted: sum(AUTOPILOT_BAD, 'reverted') },
  }
}

// Every merged PR with the ticket it belongs to, also the ones merged outside this app.
export const mergedTickets = (projects: readonly { tickets: readonly { id: string; createdAt?: string | null }[]; prs: readonly { repo: string; number: number; tickets: readonly string[]; mergedAt: string | null }[] }[]): MergedTicket[] => {
  const seen = new Set<string>()
  return projects.flatMap((project) =>
    project.prs.flatMap((pr) => {
      const key = `${pr.repo}#${pr.number}`.toLowerCase()
      const createdAt = project.tickets.find((ticket) => pr.tickets.includes(ticket.id))?.createdAt
      if (!pr.mergedAt || !createdAt || seen.has(key)) return []
      seen.add(key)
      return [{ createdAt, mergedAt: pr.mergedAt }]
    }),
  )
}
