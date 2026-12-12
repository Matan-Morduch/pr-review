import type { WorkItem } from './work'

type LeadCandidate = Pick<WorkItem, 'id' | 'kind' | 'ticket' | 'archived' | 'started' | 'sessionId' | 'slices' | 'createdAt'>

export const isLeadOf = (item: LeadCandidate, ticket: string): boolean =>
  item.kind === 'ticket' && (item.ticket ?? '').toUpperCase() === ticket.toUpperCase() && !item.archived && item.started && item.sessionId !== null && item.slices.length > 0

export const leadItem = <T extends LeadCandidate>(items: T[], ticket: string): T | null =>
  items.filter((item) => isLeadOf(item, ticket)).sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ?? null

export interface ThreadEntry {
  role: 'me' | 'claude'
  text: string
  at: string
  failed?: boolean
  fromProject: boolean
  waiting: number
}

interface ProjectMessage {
  role: 'me' | 'claude'
  text: string
  at: string
  failed?: boolean
  handoffs?: { state: string }[]
  actions?: { status: string }[]
}

const waitingIn = (message: ProjectMessage) => (message.handoffs ?? []).filter((handoff) => handoff.state === 'proposed').length + (message.actions ?? []).filter((action) => action.status === 'proposed').length

export const sharedThread = (work: { role: 'me' | 'claude'; text: string; at: string; failed?: boolean }[], project: ProjectMessage[]): ThreadEntry[] =>
  [
    ...work.map((message) => ({ role: message.role, text: message.text, at: message.at, failed: message.failed, fromProject: false, waiting: 0 })),
    ...project.map((message) => ({ role: message.role, text: message.text, at: message.at, failed: message.failed, fromProject: true, waiting: waitingIn(message) })),
  ].sort((left, right) => left.at.localeCompare(right.at))
