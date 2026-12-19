import { isItemDone } from './itemDone'
const TICKET = /\b[A-Z][A-Z0-9]*-\d+\b/

interface TaskRow {
  id: string
  kind: string
  ticket: string | null
  title: string
  group: string
}

// A task started from a ticket keeps the ticket only in its title until it is made a project.
export const ticketOfTask = ({ kind, ticket, title }: TaskRow): string | null => (kind === 'task' && ticket === null ? (TICKET.exec(title)?.[0] ?? null) : null)

export const grownTasks = (items: readonly TaskRow[], untracked: ReadonlySet<string>): Map<string, string> =>
  new Map(
    items.flatMap((item) => {
      const ticket = ticketOfTask(item)
      return ticket && untracked.has(ticket) && !isItemDone(item) ? [[ticket, item.id] as const] : []
    }),
  )

const many = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

export const growthText = ({ tickets, prs }: { tickets: number; prs: number }) => [tickets > 0 && many(tickets, 'sub-ticket'), prs > 0 && `${prs} ${prs === 1 ? 'PR' : 'PRs'}`].filter(Boolean).join(' · ')
