const TICKET = /^[A-Z][A-Z0-9]*-\d+$/

// The task's own session, plan and history stay: the ticket is all that changes, and with it the task's page becomes the project's.
export const promoted = <T extends { kind: string; ticket: string | null }>(item: T, raw: string): T => {
  if (item.kind !== 'task') throw new Error('Only a task can be made a project')
  if (item.ticket) throw new Error(`This task is already ${item.ticket}`)
  const ticket = raw.trim().toUpperCase()
  if (!TICKET.test(ticket)) throw new Error('Enter a ticket id like ANCR-1234')
  return { ...item, ticket }
}
