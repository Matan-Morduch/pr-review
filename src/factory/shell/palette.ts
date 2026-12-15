import { parsePrRef } from '../../lib/prRef'
import type { Tone } from '../ui/kit'
import { itemLink, prLink } from './routes'

export interface PaletteEntry {
  id: string
  title: string
  kind?: string
  detail?: string
  tone?: Tone
  words: string
  href?: string
  // The ticket this entry opens, so a typed ticket id does not get a second "Open …" line.
  ticket?: string
  run?: () => unknown
  rank: number
  group?: PaletteGroup
}

export type PaletteGroup = 'project' | 'open' | 'qa' | 'closed'
const GROUP_ORDER: Record<PaletteGroup, number> = { project: 1, open: 2, qa: 3, closed: 4 }
// A place, New… or a command jumps ahead of the work only when you are typing its name.
const orderOf = (entry: PaletteEntry, query: string) => (entry.group ? GROUP_ORDER[entry.group] : entry.title.toLowerCase().startsWith(query) ? 0 : 5)

export const inGroups = (entries: PaletteEntry[], query: string): PaletteEntry[] => entries.toSorted((left, right) => orderOf(left, query) - orderOf(right, query))

export const stepOf = (key: string, at: number, count: number): number | null => {
  if (count === 0) return key === 'ArrowDown' || key === 'ArrowUp' ? 0 : null
  if (key === 'ArrowDown') return (at + 1) % count
  if (key === 'ArrowUp') return (at - 1 + count) % count
  return null
}

const TICKET = /\b([A-Z][A-Z0-9]+-\d+)\b/i
const PR_LINK = /github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/i
const LIMIT = 30
const FIRST_LIMIT = 12

const scoreOf = (entry: PaletteEntry, words: string[]): number | null => {
  const title = entry.title.toLowerCase()
  const text = `${title} ${entry.words.toLowerCase()}`
  if (!words.every((word) => text.includes(word))) return null
  const named = title.split(/\W+/)
  // The words as typed, each a whole word of the title, beat words that only start it or sit inside other words.
  const phrase = words.length > 1 && ` ${named.join(' ')} `.includes(` ${words.join(' ')} `)
  const start = phrase ? 0 : words.some((word) => title.startsWith(word)) ? 1 : words.some((word) => named.includes(word)) ? 2 : 3
  return entry.rank * 10 + start
}

const direct = (query: string, defaultRepo: string): PaletteEntry | null => {
  const link = PR_LINK.exec(query)
  if (link) return { id: 'direct-pr', title: `Open #${link[2]}`, kind: 'PR', detail: link[1], words: '', href: prLink(link[1], Number(link[2])), rank: 0 }
  const plain = /^#?\d{1,7}$/.test(query) || /^[\w.-]+\/[\w.-]+#\d+$/.test(query) ? parsePrRef(query.replace(/^#/, ''), defaultRepo) : null
  if (plain) return { id: 'direct-pr', title: `Open #${plain.number}`, kind: 'PR', detail: `${plain.owner}/${plain.repo}`, words: '', href: prLink(`${plain.owner}/${plain.repo}`, plain.number), rank: 9 }
  const ticket = TICKET.exec(query)?.[1].toUpperCase()
  return ticket ? { id: 'direct-ticket', title: `Open ${ticket}`, kind: 'Ticket', words: '', href: itemLink(`feature:${ticket}`), rank: 9 } : null
}

export const matchesOf = (entries: PaletteEntry[], typed: string, defaultRepo = 'anchor-g/mono'): PaletteEntry[] => {
  const query = typed.trim()
  if (query === '') return entries.filter((entry) => entry.rank <= 1).slice(0, FIRST_LIMIT)
  const words = query.toLowerCase().split(/\s+/)
  const relevant = entries
    .map((entry) => ({ entry, score: scoreOf(entry, words) }))
    .filter((match): match is { entry: PaletteEntry; score: number } => match.score !== null)
    .sort((left, right) => left.score - right.score)
    .map((match) => match.entry)
  const found = inGroups(relevant, query.toLowerCase())
  const exact = direct(query, defaultRepo)
  const known = exact && found.some((entry) => entry.href === exact.href || (exact.kind === 'Ticket' && entry.ticket?.toUpperCase() === exact.title.slice('Open '.length)))
  const all = !exact || known ? found : exact.rank === 0 ? [exact, ...found] : [...found, exact]
  return all.slice(0, LIMIT)
}
