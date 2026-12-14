import type { HubPr, HubProject } from '../hub/hub'

export interface Named {
  id: string
  // Empty when nobody told us yet, such as while Linear does not answer. Then the id is all there is to show.
  name: string
}

// Where something belongs: the project, and the sub-ticket of it that it is about. A ticket without a parent is a project of its own; only what has no ticket at all has none.
export interface Place {
  project: Named | null
  sub: Named | null
}

export interface Places {
  of: (ticket: string, under?: string | null) => Place
  ofPr: (pr: { repo: string; number: number }) => Place
  nameOf: (ticket: string) => string
}

type ProjectSource = Pick<HubProject, 'ticket' | 'title'> & { tickets: readonly { id: string; title: string }[]; prs: readonly Pick<HubPr, 'repo' | 'number' | 'title' | 'tickets'>[] }

// What Linear says about a ticket that no project of yours lists, nearest parent first.
export interface TicketFamily {
  title: string
  parents: { id: string; title: string }[]
}

export interface MoreTickets {
  // Features that are built here before their ticket is tracked: each is a project of its own.
  features?: readonly { ticket: string; title: string }[]
  // Bugs and other tickets, with the project they are under. Null: nobody told us yet.
  tickets?: readonly { ticket: string; title: string; project: string | null }[]
  families?: Readonly<Record<string, TicketFamily>>
  // The ticket that a PR outside every project names, by `prId`.
  prTickets?: Readonly<Record<string, string>>
}

export const NOWHERE: Place = { project: null, sub: null }

const upper = (id: string) => id.toUpperCase()
const TICKET_IN_TEXT = /\b[A-Z][A-Z0-9]{1,9}-\d{1,7}\b/gi
const keyOf = (pr: { repo: string; number: number }) => `${pr.repo}#${pr.number}`.toLowerCase()

export const placesOf = (projects: readonly ProjectSource[], more: MoreTickets = {}): Places => {
  const names = new Map<string, string>()
  const name = (id: string, title: string) => {
    if (title && upper(title) !== upper(id) && !names.get(upper(id))) names.set(upper(id), title)
  }
  const tracked = new Map(projects.map((project) => [upper(project.ticket), project]))
  const listedBy = new Map<string, string[]>()
  for (const project of projects) {
    name(project.ticket, project.title)
    for (const ticket of project.tickets) {
      name(ticket.id, ticket.title)
      if (upper(ticket.id) !== upper(project.ticket)) listedBy.set(upper(ticket.id), [...(listedBy.get(upper(ticket.id)) ?? []), upper(project.ticket)])
    }
  }
  const families = new Map(Object.entries(more.families ?? {}).map(([id, family]) => [upper(id), family]))
  for (const [id, { title, parents }] of families) {
    name(id, title)
    for (const parent of parents) name(parent.id, parent.title)
  }
  for (const { ticket, title } of [...(more.features ?? []), ...(more.tickets ?? [])]) name(ticket, title)

  const named = (id: string): Named => ({ id: upper(id), name: names.get(upper(id)) ?? '' })
  // A sub-ticket you also track by itself still belongs to its parent.
  const rootOf = (id: string, seen: ReadonlySet<string> = new Set()): string => {
    const parents = (listedBy.get(id) ?? []).filter((parent) => !seen.has(parent) && parent !== id)
    const top = parents.find((parent) => !listedBy.has(parent)) ?? parents[0]
    return top === undefined ? id : rootOf(top, new Set([...seen, id]))
  }
  const placed = (project: string, sub: string | null): Place => {
    const root = rootOf(project)
    const inner = sub !== null && sub !== root ? sub : project !== root ? project : null
    return { project: named(root), sub: inner === null ? null : named(inner) }
  }

  const elsewhere = new Map<string, string>()
  for (const { ticket, project } of more.tickets ?? []) if (project !== null && !elsewhere.has(upper(ticket))) elsewhere.set(upper(ticket), upper(project))
  const ownFeatures = new Set((more.features ?? []).map(({ ticket }) => upper(ticket)))

  const of = (ticket: string, under: string | null = null): Place => {
    const id = upper(ticket)
    if (listedBy.has(id) || tracked.has(id)) return placed(id, id)
    const parent = elsewhere.get(id) ?? (under === null ? undefined : upper(under))
    if (parent !== undefined && parent !== id) return placed(parent, id)
    const parents = (families.get(id)?.parents ?? []).map((entry) => upper(entry.id))
    const known = parents.find((entry) => tracked.has(entry) || listedBy.has(entry))
    if (known !== undefined) return placed(known, id)
    const top = parents.at(-1)
    return top === undefined || ownFeatures.has(id) ? { project: named(id), sub: null } : { project: named(top), sub: named(id) }
  }

  const prs = new Map<string, Place>()
  for (const project of projects) {
    const own = new Set(project.tickets.map((ticket) => upper(ticket.id)).filter((id) => id !== upper(project.ticket)))
    for (const pr of project.prs) {
      const about = [...(pr.title.match(TICKET_IN_TEXT) ?? []), ...pr.tickets].map(upper).find((id) => own.has(id)) ?? null
      const place = placed(upper(project.ticket), about)
      const before = prs.get(keyOf(pr))
      if (!before || (!before.sub && place.sub)) prs.set(keyOf(pr), place)
    }
  }

  const ofPr: Places['ofPr'] = (pr) => {
    const ticket = more.prTickets?.[`pr:${keyOf(pr)}`]
    return prs.get(keyOf(pr)) ?? (ticket ? of(ticket) : NOWHERE)
  }
  return { of, ofPr, nameOf: (ticket) => names.get(upper(ticket)) ?? '' }
}

export const teamsOf = (projects: readonly { ticket: string }[]): ReadonlySet<string> => new Set(projects.map((project) => upper(project.ticket).split('-')[0]))

// The first ticket these texts name. Only of a Linear team you work in, so "UTF-8" and a branch called "fix-123" are no tickets.
export const ticketNamed = (texts: readonly string[], teams: ReadonlySet<string>): string | null => texts.flatMap((text) => text.match(TICKET_IN_TEXT) ?? []).map(upper).find((id) => teams.has(id.split('-')[0])) ?? null

export const sayNamed = ({ id, name }: Named): string => (name ? `${name} (${id})` : id)
export const placeText = ({ project, sub }: Place): string => [project, sub].flatMap((part) => (part ? [sayNamed(part)] : [])).join(' › ')

// The path beside the title names the project already.
export const titleInPlace = (title: string, { project, sub }: Place): string => {
  const what = title.split(' · ')[0]
  const named = `${what} · ${project?.name || project?.id}`
  if (sub || !project || (title !== named && !title.startsWith(`${named} · `))) return title
  return what + title.slice(named.length)
}
