import type { AppEvent } from './events'

const numberOf = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

// What each finished run spent itself. `cost` in the log is the running total of the whole Claude session, so adding it up counts one long session many times.
// Since 26 Dec 2026 a run also keeps `added`, what Claude says it spent since its last answer. An older run counts the rise since the last run of its session; the first one we saw of a session counts in full.
export const runCosts = (events: readonly AppEvent[]): Map<AppEvent, number> => {
  const spent = new Map<string, number>()
  const costs = new Map<AppEvent, number>()
  for (const event of events) {
    const total = event.type === 'run.finished' ? numberOf(event.data?.cost) : null
    if (total === null) continue
    const session = typeof event.data?.session === 'string' ? event.data.session : null
    const before = session === null ? 0 : (spent.get(session) ?? 0)
    // A run that broke off says 0: the total goes on from where it was.
    if (session !== null && total > 0) spent.set(session, total)
    costs.set(event, numberOf(event.data?.added) ?? (total >= before ? total - before : total))
  }
  return costs
}

export interface RunAbout {
  ticket: string | null
  pr: string | null
}

export interface CostRow extends RunAbout {
  runs: number
  cost: number
  lastWeek: number
}

const PR_KEY = /(?:^|:)([\w.-]+\/[\w.-]+#\d+)$/
const JOB_KEY = /(?:^|:)job:([^:]+)$/
const WORK_KEY = /(?:^|:)work(?:-team)?:(w-[a-z0-9]+)$/
const TICKET_KEY = /(?:^|:)orchestrator:([a-z][a-z0-9]*-\d+)$/i
const TICKET = /^[A-Z][A-Z0-9]*-\d+$/

// What a run was about, from its key. A question asked on the side carries the key of what it was asked about.
export const aboutRun = (key: string, ticketOf: { job: (id: string) => string | null | undefined; work: (id: string) => string | null | undefined }): RunAbout => {
  const pr = PR_KEY.exec(key)
  if (pr) return { ticket: null, pr: pr[1] }
  const job = JOB_KEY.exec(key)
  const work = WORK_KEY.exec(key)
  const ticket = (job ? ticketOf.job(job[1]) : work ? ticketOf.work(work[1]) : TICKET_KEY.exec(key)?.[1])?.toUpperCase()
  return { ticket: ticket !== undefined && TICKET.test(ticket) ? ticket : null, pr: null }
}

export const costRows = (events: readonly AppEvent[], weeks: { from: string; to: string; before: string }, about: (key: string) => RunAbout): CostRow[] => {
  const rows = new Map<string, CostRow>()
  for (const [event, cost] of runCosts(events)) {
    if (event.at < weeks.before || event.at >= weeks.to) continue
    const { ticket: own, pr } = about(String(event.data?.key ?? ''))
    const ticket = own ?? (pr === null ? (event.ticket ?? null) : null)
    const id = pr ?? ticket ?? ''
    const row = rows.get(id) ?? { ticket, pr, runs: 0, cost: 0, lastWeek: 0 }
    const isThisWeek = event.at >= weeks.from
    rows.set(id, { ...row, runs: row.runs + (isThisWeek ? 1 : 0), cost: row.cost + (isThisWeek ? cost : 0), lastWeek: row.lastWeek + (isThisWeek ? 0 : cost) })
  }
  return [...rows.values()]
}
