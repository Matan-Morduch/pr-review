import type { WorkItem } from '../work/work'
import { flagNamesIn } from '../work/closing'
import type { ItemDetail } from './itemTypes'

export const OUTCOMES = { fixed: 'Fixed', 'not-a-bug': 'Not a bug', 'wont-do': "Won't do" } as const
export type Outcome = keyof typeof OUTCOMES
export const isOutcome = (value: unknown): value is Outcome => typeof value === 'string' && value in OUTCOMES

export interface CloseRow {
  id: string
  label: string
  note: string
  // Writes outside the app; the sheet says where.
  where: 'slack' | 'linear' | 'app'
  on: boolean
}

export type RowState = 'waiting' | 'running' | 'done' | 'failed'
export interface RowResult {
  state: RowState
  note: string
}

export interface CloseRun {
  key: string
  item: string
  outcome: Outcome
  rows: string[]
  results: Record<string, RowResult>
  running: boolean
  at: string
}

const isOpen = (ticket: { stateType: string }) => ticket.stateType !== 'completed' && ticket.stateType !== 'canceled'

export const targetState = (outcome: Outcome) => (outcome === 'fixed' ? 'Done' : 'Canceled')

export const closeRowsOf = (item: Pick<ItemDetail, 'ticket' | 'tickets' | 'kind'>, work: Pick<WorkItem, 'links' | 'alert' | 'replySentAt' | 'fix' | 'closeTicks'> | null, ticketState: { name: string; type: string } | null, outcome: Outcome): CloseRow[] => {
  const thread = work?.links.some((link) => link.kind === 'slack') === true
  const flags = outcome === 'fixed' ? flagNamesIn([work?.fix?.summary ?? '']) : []
  const open = item.kind === 'feature' ? item.tickets.filter((ticket) => ticket.id !== item.ticket && isOpen(ticket)) : []
  const target = targetState(outcome)
  return [
    ...(thread && work && !work.replySentAt ? [{ id: 'reply', label: 'Reply in the alert thread', note: work.alert?.reply ? 'Draft ready' : 'Write the reply first', where: 'slack' as const, on: Boolean(work.alert?.reply) }] : []),
    // A CS escalation and a ticket QA still tests are moved by hand, so a moved ticket is only offered when it is open.
    ...(item.ticket && ticketState && ticketState.type !== 'completed' && ticketState.type !== 'canceled' ? [{ id: 'move', label: `Move ${item.ticket} to ${target}`, note: `now ${ticketState.name}`, where: 'linear' as const, on: true }] : []),
    ...flags.map((flag) => ({ id: `flag:${flag}`, label: `Flag ${flag} is open in production`, note: 'you opened it yourself', where: 'app' as const, on: work?.closeTicks?.includes(`flag:${flag}`) === true })),
    ...open.map((ticket) => ({ id: `cancel:${ticket.id}`, label: `Cancel ${ticket.id}`, note: `${ticket.title} · ${ticket.state}`, where: 'linear' as const, on: false })),
    { id: 'archive', label: 'Archive the item', note: 'after the rest', where: 'app' as const, on: true },
  ]
}

// Archive goes last, and only when everything picked worked.
export const nextRow = (run: Pick<CloseRun, 'rows' | 'results'>): string | null => {
  const left = run.rows.filter((id) => run.results[id]?.state !== 'done')
  const first = left.find((id) => id !== 'archive' && run.results[id]?.state !== 'failed')
  if (first) return first
  return left.length === 1 && left[0] === 'archive' && run.results.archive?.state !== 'failed' ? 'archive' : null
}

export const failedRows = (run: Pick<CloseRun, 'results'>): string[] => Object.entries(run.results).flatMap(([id, result]) => (result.state === 'failed' ? [id] : []))

export const retried = (run: CloseRun): CloseRun => ({ ...run, results: Object.fromEntries(Object.entries(run.results).filter(([, result]) => result.state === 'done')) })
