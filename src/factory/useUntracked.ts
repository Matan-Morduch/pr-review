import { useMemo } from 'react'
import { useInbox } from '../hub/useDesk'
import { useHub } from '../hub/useHub'
import { topProjects, withInboxProjects } from './shell/sideProjects'

// The tickets the Inbox groups like projects though you do not track them, with how much hangs under each.
export const useUntracked = (): ReadonlyMap<string, { tickets: number; prs: number }> => {
  const { hub } = useHub()
  const inbox = useInbox()
  return useMemo(() => new Map(withInboxProjects(topProjects(hub?.projects ?? []), hub && inbox).filter((project) => project.untracked).map((project) => [project.ticket, { tickets: project.tickets.filter((ticket) => ticket.id !== project.ticket).length, prs: project.prs.length }])), [hub, inbox])
}
