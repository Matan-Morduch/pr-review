import { featureId } from './ids'
import type { InboxAction, InboxRow, InboxTone } from './inboxTypes'
import { itemLink } from './shell/routes'

// A ticket you do not track opens the task it grew from when there is one, where its Claude is.
export const projectLink = ({ ticket, untracked }: { ticket: string; untracked?: boolean }, grown: ReadonlyMap<string, string>): string => {
  const task = untracked ? grown.get(ticket) : undefined
  return itemLink(task ?? featureId(ticket))
}

export interface InboxProject {
  ticket: string
  title: string
  blocked: InboxRow[]
  fresh: InboxRow[]
  next: { tone: InboxTone; text: string; sub: string; action: InboxAction }
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

export const inboxProjectOf = (ticket: string, inbox: { blocked: readonly InboxRow[]; fresh: readonly InboxRow[] }): InboxProject | null => {
  const blocked = inbox.blocked.filter((row) => row.project === ticket)
  const fresh = inbox.fresh.filter((row) => row.project === ticket)
  const first = blocked[0] ?? fresh[0]
  if (!first) return null
  return {
    ticket,
    title: first.place.project?.name || ticket,
    blocked,
    fresh,
    next: { tone: first.tone, text: `${blocked.length > 0 ? 'Next: you,' : 'New for you:'} ${lower(first.title)}`, sub: first.name, action: first.primary },
  }
}
