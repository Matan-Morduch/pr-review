import type { TicketFamily } from '../src/factory/projectOf.ts'
import { eachTicket } from './hub.ts'
import { type Kept, keptIn } from './keptReading.ts'

interface Ancestor {
  identifier: string
  title: string
  parent?: Ancestor | null
}

const FRESH_MS = 60 * 60_000
const AT_ONCE = 25
const PARENTS = 'parent { identifier title parent { identifier title parent { identifier title } } }'

const familyOf = (issue: { title: string; parent: Ancestor | null }): TicketFamily => {
  const parents: TicketFamily['parents'] = []
  for (let next = issue.parent; next; next = next.parent ?? null) parents.push({ id: next.identifier, title: next.title })
  return { title: issue.title, parents }
}

type Known = Record<string, { at: number; family: TicketFamily | null }>
type Read = (tickets: readonly string[]) => Promise<Record<string, TicketFamily>>

const readAll: Read = async (tickets) => Object.fromEntries(Object.entries(await eachTicket<{ title: string; parent: Ancestor | null }>(tickets, `title ${PARENTS}`)).map(([id, issue]) => [id, familyOf(issue)]))

// One ticket Linear does not have fails the whole question, so that question is asked again in halves until the odd one is alone.
const readOr = async (read: Read, tickets: readonly string[]): Promise<Record<string, TicketFamily>> => {
  try {
    return await read(tickets)
  } catch (error) {
    if (!/not found/i.test(error instanceof Error ? error.message : '')) throw error
    if (tickets.length === 1) return {}
    const half = Math.ceil(tickets.length / 2)
    return { ...(await readOr(read, tickets.slice(0, half))), ...(await readOr(read, tickets.slice(half))) }
  }
}

// The names of before a restart, so Work does not ask Linear for all of them again.
export const keptFamilies = (): Kept<Known> => keptIn('ticket-names-kept', { shape: PARENTS, forMs: FRESH_MS, saveEveryMs: 0 })

// The names and parents of tickets that no project of yours lists. Read only, and asked once an hour per ticket: titles and parents hardly change.
export const createFamilies = (read: Read = readAll, clock: () => number = Date.now, kept?: Kept<Known>) => {
  const known = new Map<string, Known[string]>()
  let before: Promise<void> | null = null
  const readKept = () =>
    (before ??= (kept?.read() ?? Promise.resolve(null)).then((stored) => {
      for (const [ticket, entry] of Object.entries(stored ?? {})) if (!known.has(ticket)) known.set(ticket, entry)
    }))
  return async (tickets: readonly string[]): Promise<Record<string, TicketFamily>> => {
    await readKept()
    const wanted = [...new Set(tickets.map((ticket) => ticket.toUpperCase()))]
    const stale = wanted.filter((ticket) => clock() - (known.get(ticket)?.at ?? -Infinity) >= FRESH_MS).sort()
    for (let at = 0; at < stale.length; at += AT_ONCE) {
      const some = stale.slice(at, at + AT_ONCE)
      const found = await readOr(read, some)
      for (const ticket of some) known.set(ticket, { at: clock(), family: found[ticket] ?? null })
    }
    if (stale.length > 0) await kept?.save(Object.fromEntries([...known].filter(([, { at }]) => clock() - at < FRESH_MS)))
    return Object.fromEntries(wanted.flatMap((ticket) => (known.get(ticket)?.family ? [[ticket, known.get(ticket)?.family as TicketFamily]] : [])))
  }
}
