import { isItemDone } from './itemDone'
import { untrusted } from '../lib/untrusted'
import { ownerName } from '../lib/owner'

export interface PlaceProject {
  ticket: string
  title: string
  tickets: readonly { id: string }[]
  finished?: boolean
}

export interface PlaceChoice {
  ticket: string
  title: string
}

export interface PlaceAsk {
  guess: PlaceChoice | null
  picks: PlaceChoice[]
}

const PLAIN = /\b[A-Z][A-Z0-9]*-\d+\b/g
const LINEAR = /linear\.app\/[^/\s]+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/g

export const ticketsIn = (texts: readonly string[]): string[] =>
  texts.flatMap((text) => {
    const linked = [...text.matchAll(LINEAR)].map((match) => match[1].toUpperCase())
    return [...[...text.replace(LINEAR, ' ').matchAll(PLAIN)].map((match) => match[0]), ...linked]
  })

const SMALL = new Set(['the', 'and', 'for', 'from', 'with', 'into', 'onto', 'that', 'this', 'not', 'are', 'was', 'when', 'one', 'all', 'its', 'new', 'old', 'about', 'again', 'something', 'fail', 'fails'])
const wordsOf = (text: string) => new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2 && !SMALL.has(word)))
const shared = (left: ReadonlySet<string>, right: ReadonlySet<string>) => [...left].filter((word) => right.has(word)).length

const MAX_PICKS = 5
const NAME_WORDS = 2

const choiceOf = ({ ticket, title }: PlaceProject): PlaceChoice => ({ ticket, title })

// A named ticket is the strongest sign; a close name only counts when no other project is as close.
export const guessPlace = (work: { title: string; texts: readonly string[] }, projects: readonly PlaceProject[]): PlaceAsk => {
  const named = ticketsIn([work.title, ...work.texts])
  const mentions = (project: PlaceProject) => named.filter((id) => id === project.ticket.toUpperCase() || project.tickets.some((ticket) => ticket.id.toUpperCase() === id)).length
  const words = wordsOf(work.title)
  const scored = projects.map((project, at) => ({ project, at, mentions: mentions(project), name: shared(words, wordsOf(project.title)) }))
  const byMentions = scored.filter((entry) => entry.mentions > 0).sort((left, right) => right.mentions - left.mentions)
  const byName = scored.filter((entry) => !entry.project.finished && entry.name >= NAME_WORDS).sort((left, right) => right.name - left.name)
  const top = byMentions.length > 0 ? (byMentions[0].mentions > (byMentions[1]?.mentions ?? 0) ? byMentions[0] : null) : byName[0] && byName[0].name > (byName[1]?.name ?? 0) ? byName[0] : null
  const picks = scored
    .filter((entry) => entry !== top && !entry.project.finished)
    .sort((left, right) => right.mentions - left.mentions || right.name - left.name || left.at - right.at)
    .slice(0, MAX_PICKS)
    .map((entry) => choiceOf(entry.project))
  return { guess: top ? choiceOf(top.project) : null, picks }
}

interface PlaceWork {
  kind: 'ticket' | 'idea' | 'alert' | 'task'
  ticket: string | null
  archived: boolean
  project?: string | null
  alone?: boolean
  alert: unknown
  task: unknown
  idea: unknown
}

const FIRST_LOOK = { alert: 'alert', task: 'task', idea: 'idea' } as const

export const asksPlace = (work: PlaceWork, view: { ticket: string | null; project: string | null; group: string }): boolean => {
  if (work.kind === 'ticket' || work.archived || work.project || work.alone || work.ticket) return false
  if (view.ticket || view.project || isItemDone(view)) return false
  return work[FIRST_LOOK[work.kind]] !== null
}

interface ReadWork {
  title: string
  notes: string
  links: readonly { url: string }[]
  alert: { summary: string; cause: string; checked: string; why?: string; timeline: readonly { text: string }[]; evidence?: readonly { fact: string }[] } | null
  task: { found: Record<string, string> } | null
  messages: readonly { text: string }[]
}

export const textsOfWork = ({ title, notes, links, alert, task, messages }: ReadWork): string[] =>
  [
    title,
    notes,
    ...links.map((link) => link.url),
    ...(alert ? [alert.summary, alert.cause, alert.checked, alert.why ?? '', ...alert.timeline.map((entry) => entry.text), ...(alert.evidence ?? []).map((entry) => entry.fact)] : []),
    ...Object.values(task?.found ?? {}),
    ...messages.map((message) => message.text),
  ].filter(Boolean)

const NOUN = { alert: 'bug', task: 'task', idea: 'idea', ticket: 'ticket' } as const
const MAX_SUMMARY = 600

export const placedText = (work: { kind: keyof typeof NOUN; title: string; summary: string }, ticket: string): string =>
  [`${ownerName()} put a ${NOUN[work.kind]} under ${ticket}. Nothing to do now unless it changes your plan.`, untrusted('the new work item', [work.title, work.summary.slice(0, MAX_SUMMARY)].filter(Boolean).join('\n'))].join('\n')

export interface PlaceAnswer {
  project: string | null
  create: boolean
}

const TICKET = /^[A-Z][A-Z0-9]*-\d+$/

export const readPlace = (body: Record<string, unknown>): PlaceAnswer => {
  if (body.alone === true) return { project: null, create: false }
  const project = typeof body.project === 'string' ? body.project.trim().toUpperCase() : ''
  if (!TICKET.test(project)) throw new Error('Pick a project, or enter a ticket id like ANCR-1234')
  return { project, create: body.create === true }
}

export const withPlace = <T extends { project?: string | null; alone?: boolean }>(item: T, { project }: PlaceAnswer): T => ({ ...item, project, alone: project === null })
