import { WITH_QA_STATE } from '../hub/automation'
import type { WorkItem } from '../work/work'
import { type ClosePr, repairPrs } from '../work/closing'
import type { ItemDetail, WorkKindName } from './itemTypes'
import type { RowRun } from './rowRun'

export const OUTCOMES = { fixed: 'Fixed', 'not-a-bug': 'Not a bug', 'wont-do': "Won't do" } as const
export type Outcome = keyof typeof OUTCOMES
export const isOutcome = (value: unknown): value is Outcome => typeof value === 'string' && value in OUTCOMES

// "Not a bug" only means something for a bug; anything else that got done is "Done", not "Fixed".
export const outcomeLabel = (outcome: Outcome, kind: WorkKindName) => (outcome === 'fixed' && kind !== 'bug' ? 'Done' : OUTCOMES[outcome])
export const outcomesOf = (kind: WorkKindName): { value: Outcome; label: string }[] =>
  (Object.keys(OUTCOMES) as Outcome[]).filter((outcome) => kind === 'bug' || outcome !== 'not-a-bug').map((value) => ({ value, label: outcomeLabel(value, kind) }))

export interface CloseRow {
  id: string
  label: string
  note: string
  // Writes outside the app; the sheet says where.
  where: 'slack' | 'linear' | 'app'
  on: boolean
}

export interface CloseRun extends RowRun {
  outcome: Outcome
  // The state the ticket moves to; runs saved before it had one move to targetState(outcome).
  to?: string
}

// QA took it from Ready for QA: moving it there again would take it out of their hands.
const isWithQaAlready = (state: string, target: string) => WITH_QA_STATE(state) && WITH_QA_STATE(target)
const isOpen = (ticket: { stateType: string }) => ticket.stateType !== 'completed' && ticket.stateType !== 'canceled'

// What the sheet learns besides the ticket: flags the code of this item names, its PRs, and what you ticked before.
export interface CloseFacts {
  flags: string[]
  prs: ClosePr[]
  ticks: string[]
  // The sub-tickets of a bug; a feature already knows its own.
  subTickets?: { id: string; title: string; state: string; stateType: string }[]
  // Where the last passed check on demo would move the bug: Ready for QA when QA tests what its creator files.
  fixedTo?: string
}
export const NO_FACTS: CloseFacts = { flags: [], prs: [], ticks: [] }

// inCode is null when the machine did not answer: a guessed flag is worse than none, so the sheet says it could not check.
export const flagFactsOf = (names: readonly string[], inCode: Record<string, boolean> | null): { flags: string[]; flagNote: string } => {
  if (inCode === null && names.length > 0) return { flags: [], flagNote: 'No flag found · the code on master could not be checked' }
  const flags = names.filter((name) => inCode?.[name] === true)
  return { flags, flagNote: flags.length === 0 ? 'No feature flag found in the code on master' : '' }
}

export const targetState =(outcome: Outcome, fixedTo = 'Done') => (outcome === 'fixed' ? fixedTo : 'Canceled')

interface CheckJob {
  kind: string
  state: string
  result?: Record<string, unknown> | null
}

export const fixedTargetOf = (jobs: readonly CheckJob[], ticket: string | null): string | undefined => {
  const last = jobs.findLast((job) => job.kind === 'verify' && job.state === 'done' && Array.isArray(job.result?.canMove) && (job.result.canMove as { ticket?: unknown }[]).some((move) => move?.ticket === ticket))
  if (!ticket || last?.result?.fixed !== true) return undefined
  const move = (last.result.canMove as { ticket?: unknown; to?: unknown }[]).find((entry) => entry?.ticket === ticket)
  return typeof move?.to === 'string' && move.to ? move.to : undefined
}

export const closeRowsOf = (item: Pick<ItemDetail, 'ticket' | 'tickets' | 'kind'>, work: Pick<WorkItem, 'links' | 'alert' | 'replySentAt'> | null, ticketState: { name: string; type: string } | null, outcome: Outcome, found: CloseFacts = NO_FACTS): CloseRow[] => {
  const thread = work?.links.some((link) => link.kind === 'slack') === true
  const ticked = (id: string) => found.ticks.includes(id)
  const open = (item.kind === 'feature' ? item.tickets : (found.subTickets ?? [])).filter((ticket) => ticket.id !== item.ticket && isOpen(ticket))
  const target = targetState(outcome, found.fixedTo)
  return [
    ...(thread && work && !work.replySentAt ? [{ id: 'reply', label: 'Reply in the alert thread', note: work.alert?.reply ? 'Draft ready' : 'Write the reply first', where: 'slack' as const, on: Boolean(work.alert?.reply) }] : []),
    // A CS escalation and a ticket QA still tests are moved by hand, so a moved ticket is only offered when it is open.
    ...(item.ticket && ticketState && ticketState.type !== 'completed' && ticketState.type !== 'canceled' && ticketState.name !== target && !isWithQaAlready(ticketState.name, target) ? [{ id: 'move', label: `Move ${item.ticket} to ${target}`, note: `now ${ticketState.name}`, where: 'linear' as const, on: true }] : []),
    ...(outcome === 'fixed' ? found.flags : []).map((flag) => ({ id: `flag:${flag}`, label: `Flag ${flag} is open in production`, note: ticked(`flag:${flag}`) ? 'you said so' : 'tick it once you opened it', where: 'app' as const, on: ticked(`flag:${flag}`) })),
    ...(outcome === 'fixed' ? repairPrs(found.prs) : []).map((pr) => ({ id: `repair:${pr.number}`, label: `The data repair of #${pr.number} ran in production`, note: ticked(`repair:${pr.number}`) ? 'you said so' : pr.title, where: 'app' as const, on: ticked(`repair:${pr.number}`) })),
    ...open.map((ticket) => ({ id: `cancel:${ticket.id}`, label: `Cancel ${ticket.id}`, note: `${ticket.title} · ${ticket.state}`, where: 'linear' as const, on: false })),
    { id: 'archive', label: 'Archive the item', note: 'after the rest', where: 'app' as const, on: true },
  ]
}
