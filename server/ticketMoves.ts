import path from 'node:path'
import { events } from './events.ts'
import { ticketStateOf } from './hub.ts'
import { DATA_DIR, readJson, writeJson } from './store.ts'

const FILE = path.join(DATA_DIR, 'ticket-states.json')
const KEEP = 200

type States = Record<string, string>
type Stored = Record<string, States>

let writing: Promise<unknown> = Promise.resolve()
const change = (apply: (stored: Stored) => Stored): Promise<void> => {
  const next = writing.then(async () => writeJson(FILE, Object.fromEntries(Object.entries(apply(((await readJson(FILE)) as Stored | null) ?? {})).slice(-KEEP))))
  writing = next.catch(() => undefined)
  return next
}

const statesOf = async (tickets: string[]): Promise<States> => {
  const found = await Promise.all(tickets.map(async (ticket) => [ticket, await ticketStateOf(ticket)] as const))
  return Object.fromEntries(found.filter((entry): entry is readonly [string, string] => entry[1] !== null))
}

// Claude moves some tickets itself, so the app reads the state before and after its run: only then can the log say where it was, and undo it.
export const rememberStates = async (run: string, tickets: string[]): Promise<void> => {
  if (tickets.length === 0) return
  const states = await statesOf(tickets)
  await change((stored) => ({ ...stored, [run]: states }))
}

export const noteMovesOf = async (run: string, data: Record<string, string> = {}): Promise<{ ticket: string; to: string }[]> => {
  await writing
  const before = ((await readJson(FILE)) as Stored | null)?.[run]
  if (!before) return []
  const after = await statesOf(Object.keys(before))
  await change(({ [run]: _done, ...rest }) => rest)
  const moves = Object.entries(after).flatMap(([ticket, to]) => (before[ticket] && before[ticket] !== to ? [{ ticket, from: before[ticket], to }] : []))
  for (const { ticket, from, to } of moves) events.note({ type: 'ticket.moved', by: 'app', ticket, where: 'linear', text: `Claude moved ${ticket} to ${to}`, data: { ...data, from, to }, undo: { kind: 'ticket-state', data: { ticket, from, to } } })
  return moves
}
