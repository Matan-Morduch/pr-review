import type { OpenTicket } from '../api'

export interface TicketNode {
  id: string
  title: string
  url: string
  ticket: OpenTicket | null
  children: TicketNode[]
}

export const ticketTree = (tickets: readonly OpenTicket[]): TicketNode[] => {
  const nodes = new Map<string, TicketNode>(tickets.map((ticket) => [ticket.id, { id: ticket.id, title: ticket.title, url: ticket.url, ticket, children: [] }]))
  const roots: TicketNode[] = []
  for (const ticket of tickets) {
    const node = nodes.get(ticket.id) as TicketNode
    if (!ticket.parent) {
      roots.push(node)
      continue
    }
    const known = nodes.get(ticket.parent.id)
    const parent = known ?? { id: ticket.parent.id, title: ticket.parent.title, url: ticket.parent.url, ticket: null, children: [] }
    if (!known) {
      nodes.set(parent.id, parent)
      roots.push(parent)
    }
    parent.children.push(node)
  }
  return roots
}
