import type { QueuedMessage, WorkItem } from './work'

type LeadCandidate = Pick<WorkItem, 'id' | 'kind' | 'ticket' | 'archived' | 'started' | 'sessionId' | 'slices' | 'createdAt' | 'freshLead'>

export const isLeadOf = (item: LeadCandidate, ticket: string): boolean =>
  item.kind === 'ticket' && (item.ticket ?? '').toUpperCase() === ticket.toUpperCase() && !item.archived && (item.started || item.freshLead === true) && item.sessionId !== null && item.slices.length > 0

export const leadsByTicket = <T extends LeadCandidate>(items: T[]): Record<string, string> =>
  Object.fromEntries(
    [...new Set(items.flatMap((item) => (item.ticket ? [item.ticket.toUpperCase()] : [])))].flatMap((ticket) => {
      const lead = leadItem(items, ticket)
      return lead ? [[ticket, lead.id]] : []
    }),
  )

export const leadItem = <T extends LeadCandidate>(items: T[], ticket: string): T | null =>
  items.filter((item) => isLeadOf(item, ticket)).sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ?? null

export interface ThreadEntry {
  role: 'me' | 'claude'
  text: string
  at: string
  failed?: boolean
  fromProject: boolean
  waiting: number
  side?: boolean
}

interface ProjectMessage {
  role: 'me' | 'claude'
  text: string
  at: string
  failed?: boolean
  side?: boolean
  handoffs?: { state: string }[]
  actions?: { status: string }[]
}

const waitingIn = (message: ProjectMessage) => (message.handoffs ?? []).filter((handoff) => handoff.state === 'proposed').length + (message.actions ?? []).filter((action) => action.status === 'proposed').length

export const sharedThread = (work: { role: 'me' | 'claude'; text: string; at: string; failed?: boolean; side?: boolean }[], project: ProjectMessage[]): ThreadEntry[] =>
  [
    ...work.map((message) => ({ role: message.role, text: message.text, at: message.at, failed: message.failed, side: message.side, fromProject: false, waiting: 0 })),
    ...project.map((message) => ({ role: message.role, text: message.text, at: message.at, failed: message.failed, side: message.side, fromProject: true, waiting: waitingIn(message) })),
  ].sort((left, right) => left.at.localeCompare(right.at))

export const takeQueue = (queued: readonly QueuedMessage[]): { send: { to: QueuedMessage['to']; text: string } | null; rest: QueuedMessage[] } => {
  const first = queued[0]
  if (!first) return { send: null, rest: [] }
  const taken = queued.filter((message) => message.to === first.to)
  const text = taken.length === 1 ? taken[0].text : ['Matan sent these while you were working:', ...taken.map((message, index) => `${index + 1}. ${message.text}`)].join('\n\n')
  return { send: { to: first.to, text }, rest: queued.filter((message) => message.to !== first.to) }
}
