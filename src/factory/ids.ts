import { TICKET_ID } from '../hub/hub'

export type ItemKind = 'feature' | 'bug' | 'task' | 'idea' | 'pr' | 'work'

export const featureId = (ticket: string) => `feature:${ticket.toUpperCase()}`
export const bugId = (ticket: string) => `bug:${ticket.toUpperCase()}`
export const devtestBugId = (job: string, index: number) => `bug:dt:${job}:${index}`
export const taskId = (project: string, improvement: string) => `task:imp:${project.toUpperCase()}:${improvement}`
export const workItemId = (id: string) => `work:${id}`
export const prId = (repo: string, number: number) => `pr:${repo}#${number}`.toLowerCase()

const SLACK_MESSAGE = /^https?:\/\/[a-z0-9-]+\.slack\.com\/archives\/([A-Z0-9]+)\/p(\d{10})(\d{6})/i
const PLAIN_TS = /^https?:\/\/[a-z0-9-]+\.slack\.com\/archives\/([A-Z0-9]+)\/p(\d+)/i

export const alertId = (link: string): string | null => {
  const exact = SLACK_MESSAGE.exec(link)
  if (exact) return `bug:alert:${exact[1].toUpperCase()}:${exact[2]}.${exact[3]}`
  const loose = PLAIN_TS.exec(link)
  return loose ? `bug:alert:${loose[1].toUpperCase()}:${loose[2]}` : null
}

export interface ItemRef {
  kind: ItemKind
  ticket: string | null
}

export const readId = (id: string): ItemRef | null => {
  const [head, ...rest] = id.split(':')
  const tail = rest.join(':')
  if (!tail) return null
  if (head === 'feature') return TICKET_ID.test(tail) ? { kind: 'feature', ticket: tail } : null
  if (head === 'bug') return { kind: 'bug', ticket: TICKET_ID.test(tail) ? tail : null }
  if (head === 'task') return { kind: 'task', ticket: rest[0] === 'imp' ? (rest[1] ?? null) : null }
  if (head === 'work' || head === 'pr') return { kind: head, ticket: null }
  return null
}

export interface IdSources {
  projects: readonly string[]
  work: readonly { id: string; kind: 'ticket' | 'idea' | 'alert' | 'task'; ticket: string | null; fixTicket?: string | null; archived: boolean; createdAt: string; links: readonly { url: string }[]; project?: string | null }[]
  bugs: readonly { ticket: string; project: string; firstSeenAt: string | null }[]
  alerts: readonly { link: string; ticket?: string | null }[]
  devtestBugs: readonly { job: string; index: number; ticket: string | null }[]
  improvements: readonly { project: string; id: string }[]
}

export const NO_SOURCES: IdSources = { projects: [], work: [], bugs: [], alerts: [], devtestBugs: [], improvements: [] }

export interface KnownItem {
  id: string
  kind: ItemKind
  ticket: string | null
  aliases: string[]
  workId: string | null
  earlierAttempts: string[]
  project: string | null
  alsoUnder: string[]
}

export interface ItemIds {
  items: Map<string, KnownItem>
  resolve: (id: string) => string
  ofTicket: (ticket: string) => string
}

type Dated = Pick<IdSources['work'][number], 'ticket' | 'fixTicket' | 'archived' | 'createdAt'>

const ticketOfWork = (item: Dated) => item.fixTicket ?? item.ticket

const newestFirst = (left: Dated, right: Dated) => Number(left.archived) - Number(right.archived) || right.createdAt.localeCompare(left.createdAt)

// The work item an item page of this ticket shows, as `itemIds` picks it.
export const workOfTicket = <W extends Dated>(work: readonly W[], ticket: string): W | null => [...work].sort(newestFirst).find((item) => ticketOfWork(item)?.toUpperCase() === ticket.toUpperCase()) ?? null

const seenTime = (at: string | null) => (at ? Date.parse(at) : Number.MAX_SAFE_INTEGER)
const bySeenAt = (left: { firstSeenAt: string | null }, right: { firstSeenAt: string | null }) => seenTime(left.firstSeenAt) - seenTime(right.firstSeenAt)

export const itemIds = (sources: IdSources): ItemIds => {
  const items = new Map<string, KnownItem>()
  const canonical = new Map<string, string>()
  const upper = (ticket: string) => ticket.toUpperCase()
  const bugTickets = new Set([
    ...sources.bugs.map((bug) => upper(bug.ticket)),
    ...sources.work.filter((item) => item.kind === 'alert').flatMap((item) => ticketOfWork(item) ?? []).map(upper),
    ...sources.alerts.flatMap((alert) => alert.ticket ?? []).map(upper),
    ...sources.devtestBugs.flatMap((bug) => bug.ticket ?? []).map(upper),
  ])
  const ofTicket = (ticket: string) => (bugTickets.has(upper(ticket)) ? bugId(ticket) : featureId(ticket))

  const item = (id: string, kind: ItemKind): KnownItem => {
    const known = items.get(id) ?? { id, kind, ticket: readId(id)?.ticket ?? null, aliases: [], workId: null, earlierAttempts: [], project: null, alsoUnder: [] }
    items.set(id, known)
    canonical.set(id, id)
    return known
  }
  const alias = (from: string | null, to: KnownItem) => {
    if (!from || from === to.id || to.aliases.includes(from)) return
    to.aliases.push(from)
    canonical.set(from, to.id)
  }
  const ticketItem = (ticket: string) => {
    const id = ofTicket(ticket)
    const found = item(id, id.startsWith('bug:') ? 'bug' : 'feature')
    alias(id.startsWith('bug:') ? featureId(ticket) : bugId(ticket), found)
    return found
  }

  for (const ticket of sources.projects) ticketItem(ticket)

  for (const bug of [...sources.bugs].sort(bySeenAt)) {
    const found = ticketItem(bug.ticket)
    if (found.project === null) found.project = bug.project
    else if (found.project !== bug.project && !found.alsoUnder.includes(bug.project)) found.alsoUnder.push(bug.project)
  }

  for (const entry of [...sources.work].sort(newestFirst)) {
    const ticket = ticketOfWork(entry)
    const fromAlert = entry.kind === 'alert' ? (entry.links.map((link) => alertId(link.url)).find((id) => id !== null) ?? null) : null
    const found = ticket ? ticketItem(ticket) : fromAlert ? item(fromAlert, 'bug') : item(workItemId(entry.id), entry.kind === 'ticket' ? 'feature' : entry.kind === 'alert' ? 'bug' : entry.kind)
    alias(workItemId(entry.id), found)
    alias(fromAlert, found)
    if (found.workId === null) found.workId = entry.id
    else found.earlierAttempts.push(entry.id)
    if (entry.project && found.project === null) found.project = entry.project
  }

  for (const alert of sources.alerts) {
    const id = alertId(alert.link)
    if (!id) continue
    if (alert.ticket) alias(id, ticketItem(alert.ticket))
    else if (!canonical.has(id)) item(id, 'bug')
  }

  for (const bug of sources.devtestBugs) {
    const id = devtestBugId(bug.job, bug.index)
    if (bug.ticket) alias(id, ticketItem(bug.ticket))
    else item(id, 'bug')
  }

  for (const improvement of sources.improvements) item(taskId(improvement.project, improvement.id), 'task').project ??= improvement.project

  return { items, resolve: (id) => canonical.get(id) ?? id, ofTicket: (ticket) => canonical.get(featureId(ticket)) ?? ofTicket(ticket) }
}

// The id an old address points at. `?work=` and `?project=` keep working by going through `resolve`.
export const idOfSearch = (search: string): string | null => {
  const params = new URLSearchParams(search)
  const pr = params.get('pr')
  if (pr) return /^[^/\s]+\/[^/\s]+#\d+$/.test(pr) ? `pr:${pr}`.toLowerCase() : null
  const work = params.get('work')
  if (work) return workItemId(work)
  const project = params.get('project')
  if (!project) return null
  const devtest = /^(.+)\.(\d+)$/.exec(params.get('bug') ?? '')
  if (devtest) return devtestBugId(devtest[1], Number(devtest[2]))
  const ticket = params.get('ticket')
  if (ticket) return bugId(ticket)
  const improvement = params.get('improvement')
  return improvement ? taskId(project, improvement) : featureId(project)
}
