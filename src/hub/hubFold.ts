import type { HubProject } from './hub'

type Finishable = { ticket: string; tickets: readonly { id: string; stateType?: string }[]; reopened?: boolean }

export const isFinished = (project: Finishable) => project.reopened !== true && project.tickets.find((ticket) => ticket.id === project.ticket)?.stateType === 'completed'

type Waitable = Pick<HubProject, 'ticket' | 'tickets' | 'prs'>

export const samePerson = (left: string, right: string) =>
  left
    .toLowerCase()
    .replace(/@.*$/, '')
    .replace(/[^a-z0-9]/g, '') ===
  right
    .toLowerCase()
    .replace(/@.*$/, '')
    .replace(/[^a-z0-9]/g, '')

const shortName = (person: string) => (person.includes('@') ? person.replace(/@.*$/, '') : person.split(' ')[0])

const isOpen = (stateType: string) => stateType !== 'completed' && stateType !== 'canceled'

const withQa = (state: string) => /qa/i.test(state) && !/fail/i.test(state)

export const projectWait = (project: Waitable, viewer: string): string[] | null => {
  if (isFinished(project)) return null
  if (project.prs.some((pr) => pr.state === 'open' && samePerson(pr.author, viewer))) return null
  const children = project.tickets.filter((ticket) => ticket.id !== project.ticket && isOpen(ticket.stateType))
  const parent = project.tickets.find((ticket) => ticket.id === project.ticket)
  const counted = children.length > 0 ? children : parent ? [parent] : []
  if (counted.length === 0) return null
  const waits = counted.map((ticket) => {
    if (withQa(ticket.state)) return `${ticket.id} in QA`
    if (!ticket.assignee) return `${ticket.id} not assigned`
    return samePerson(ticket.assignee, viewer) ? null : `${ticket.id} with ${shortName(ticket.assignee)}`
  })
  return waits.every((wait): wait is string => wait !== null) ? waits : null
}
