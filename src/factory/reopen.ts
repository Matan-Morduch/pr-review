import type { BugTicket } from '../hub/automation'

export interface PrKey {
  repo: string
  number: number
}

export interface SeenBug extends BugTicket {
  description: string
  links: PrKey[]
}

export interface ClosedFeature {
  ticket: string
  title: string
  closedAt: string | null
  tickets: readonly string[]
  prs: readonly PrKey[]
  // Archived projects are no longer loaded, so their list of PRs can be missing.
  archived: boolean
}

export interface Reopened {
  ticket: string
  title: string
  // ANCR-x, or the job of the production check.
  by: string
  bug: BugTicket | null
  // Why it belongs to this feature: "#14737", or the ticket it is under.
  pointsAt: string
  text: string
  at: string
  closedAt: string | null
  // Found, and you were not asked yet or did not answer: the feature is still closed. Entries of before this was asked have no such mark, and are back.
  waits?: true
  // Closed again, or you chose Ignore: the same bug does not ask a second time.
  endedAt?: string
  ignored?: true
}

export interface ReopenStore {
  entries: Reopened[]
  checkedAt: string | null
}
export const NO_REOPENED: ReopenStore = { entries: [], checkedAt: null }

const PULL = /github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/g
const NUMBER = /(?<![\w/&])#(\d{1,7})\b/g

export interface Pointer {
  repo: string | null
  number: number
}

// The text of a ticket is written by other people: only numbers are taken from it.
export const pointersOf = (bug: Pick<SeenBug, 'title' | 'description' | 'links'>): Pointer[] => {
  const text = `${bug.title}\n${bug.description}`
  const found: Pointer[] = [
    ...bug.links,
    ...[...text.matchAll(PULL)].map((match) => ({ repo: match[1], number: Number(match[2]) })),
    ...[...text.matchAll(NUMBER)].map((match) => ({ repo: null, number: Number(match[1]) })),
  ]
  return [...new Map(found.map((pointer) => [`${pointer.repo?.toLowerCase() ?? ''}#${pointer.number}`, pointer])).values()]
}

const same = (pointer: Pointer, pr: PrKey) => pointer.number === pr.number && (pointer.repo === null || pointer.repo.toLowerCase() === pr.repo.toLowerCase())
const isOpen = (bug: Pick<BugTicket, 'stateType'>) => bug.stateType !== 'completed' && bug.stateType !== 'canceled'

const reasonOf = (bug: SeenBug, feature: ClosedFeature): string | null => {
  const pr = feature.prs.find((candidate) => pointersOf(bug).some((pointer) => same(pointer, candidate)))
  if (pr) return `#${pr.number}`
  return bug.parent !== null && feature.tickets.includes(bug.parent) ? bug.parent : null
}

export const reopenedBy = (features: readonly ClosedFeature[], bugs: readonly SeenBug[], known: readonly Reopened[], at: string): Reopened[] =>
  bugs.filter(isOpen).flatMap((bug): Reopened[] => {
    if (known.some((entry) => entry.by === bug.id)) return []
    for (const feature of features) {
      if (bug.id === feature.ticket || (feature.closedAt !== null && bug.createdAt !== null && bug.createdAt < feature.closedAt)) continue
      const pointsAt = reasonOf(bug, feature)
      if (!pointsAt) continue
      const { description: _description, links: _links, ...ticket } = bug
      return [{ ticket: feature.ticket, title: feature.title, by: bug.id, bug: ticket, pointsAt, text: bug.title, at, closedAt: feature.closedAt, waits: true }]
    }
    return []
  })

// Pull requests that an archived feature may own: its list was not kept in older versions, so GitHub is asked for their titles.
export const unknownPointers = (features: readonly ClosedFeature[], bugs: readonly SeenBug[]): number[] =>
  features.some((feature) => feature.archived && feature.prs.length === 0) ? [...new Set(bugs.filter(isOpen).flatMap((bug) => pointersOf(bug).map((pointer) => pointer.number)))].filter((number) => !features.some((feature) => feature.prs.some((pr) => pr.number === number))) : []

const lasts = (entry: Reopened) => entry.endedAt === undefined
// The features that are back.
export const openEntries = (entries: readonly Reopened[]): Reopened[] => entries.filter((entry) => lasts(entry) && !entry.waits)
// The features that are closed, with something found on them that waits for your answer.
export const waitingEntries = (entries: readonly Reopened[]): Reopened[] => entries.filter((entry) => lasts(entry) && entry.waits === true)

// You reopened it: everything found on it until now is part of it.
export const broughtBack = (entries: readonly Reopened[], ticket: string): Reopened[] =>
  entries.map((entry) => {
    if (entry.ticket !== ticket || !lasts(entry) || !entry.waits) return entry
    const { waits: _waits, ...back } = entry
    return back
  })

// Only what you saw in the row: a bug that came in since still asks.
export const ignoredNow = (entries: readonly Reopened[], ticket: string, by: readonly string[], at: string): Reopened[] =>
  entries.map((entry) => (entry.ticket === ticket && lasts(entry) && entry.waits && by.includes(entry.by) ? { ...entry, endedAt: at, ignored: true as const } : entry))

// Nothing to ask any more: the bug was closed, or the feature was opened in another way.
export const settledBySelf = (entries: readonly Reopened[], openFeatures: ReadonlySet<string>, at: string): Reopened[] =>
  entries.map((entry) => (lasts(entry) && entry.waits && (openFeatures.has(entry.ticket) || (entry.bug !== null && !isOpen(entry.bug))) ? { ...entry, endedAt: at } : entry))

export interface ReopenAsk {
  ticket: string
  title: string
  // Every bug and check the answer is about.
  by: string[]
  // The run of the check in production, when one of them is.
  check: string | null
  detail: string
  at: string
}

// One question per feature, however much was found on it.
export const reopenAsks = (entries: readonly Reopened[], now: number): ReopenAsk[] => {
  const waiting = waitingEntries(entries)
  return [...new Set(waiting.map((entry) => entry.ticket))].map((ticket) => {
    const mine = waiting.filter((entry) => entry.ticket === ticket)
    const check = mine.findLast((entry) => entry.bug === null) ?? null
    const first = check ?? mine[0]
    const said = (check ? check.text : `${first.by} points at ${first.pointsAt}: ${first.text}`) + (mine.length > 1 ? ` · and ${mine.length - 1} more` : '')
    return { ticket, title: first.title, by: mine.map((entry) => entry.by), check: check?.by ?? null, detail: said + closedText(first.closedAt, now), at: mine[0].at }
  })
}

const DAY = 24 * 60 * 60_000
const closedText = (closedAt: string | null, now: number) => {
  if (closedAt === null) return ''
  const days = Math.floor((now - Date.parse(closedAt)) / DAY)
  return days <= 0 ? ' · was closed today' : days === 1 ? ' · was closed yesterday' : ` · was closed ${days} days ago`
}

export const reopenText = (entry: Reopened, now: number): string => (entry.bug ? `${entry.by} points at ${entry.pointsAt}: ${entry.text}` : `The check in production found something: ${entry.text}`) + closedText(entry.closedAt, now)

// A bug that arrives while you are closing is news: it stays.
export const ended = (entries: readonly Reopened[], ticket: string, at: string): Reopened[] => entries.map((entry) => (entry.ticket === ticket && entry.endedAt === undefined && entry.at <= at ? { ...entry, endedAt: at } : entry))
