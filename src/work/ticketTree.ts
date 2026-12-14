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

export interface TicketGroup {
  // Null for tickets that stand alone.
  parent: { id: string; title: string } | null
  tickets: OpenTicket[]
}

const mineUnder = (node: TicketNode): OpenTicket[] => [...(node.ticket ? [node.ticket] : []), ...node.children.flatMap(mineUnder)]

// Sub-tickets read as one piece of work under the name of their parent.
export const ticketGroups = (tickets: readonly OpenTicket[]): TicketGroup[] => {
  const roots = ticketTree(tickets)
  const alone = roots.filter((node) => node.children.length === 0).flatMap(mineUnder)
  const families = roots.filter((node) => node.children.length > 0).map((node): TicketGroup => ({ parent: { id: node.id, title: node.title }, tickets: mineUnder(node) }))
  return [...families, ...(alone.length > 0 ? [{ parent: null, tickets: alone }] : [])]
}
