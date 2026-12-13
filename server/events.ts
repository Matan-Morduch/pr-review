import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { currentActor } from './actor.ts'
import { DATA_DIR, HttpError } from './store.ts'
import { bump } from './topics.ts'
import { type AppEvent, blockedChanges, type EventFilter, type EventRow, openBlocked, parseEvents, selectEvents, UNDONE, undoneTimes } from '../src/factory/events.ts'
import { type MergedTicket, measuresOf } from '../src/factory/measures.ts'

export type NewEvent = Omit<AppEvent, 'id' | 'at' | 'by'> & { by?: AppEvent['by'] }
interface BlockedRow {
  key: string
  title: string
  item?: string
}
type UndoHandler = (data: Record<string, string>) => Promise<string>

export const createEventLog = (file: string, clock: () => Date = () => new Date()) => {
  let loaded: Promise<AppEvent[]> | null = null
  let writing: Promise<unknown> = Promise.resolve()
  const undoers = new Map<string, UndoHandler>()
  const undoing = new Set<string>()
  let tracking: Promise<unknown> = Promise.resolve()

  const load = (): Promise<AppEvent[]> =>
    (loaded ??= readFile(file, 'utf8').then(
      async (text) => {
        // A crash can leave half a line; without this the next event would be glued to it and lost.
        if (text && !text.endsWith('\n')) await appendFile(file, '\n')
        return parseEvents(text)
      },
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return []
        loaded = null
        throw error
      },
    ))

  const append = (event: NewEvent): Promise<AppEvent> => {
    const full: AppEvent = { id: randomUUID(), at: clock().toISOString(), by: currentActor(), ...event }
    const next = writing.then(async () => {
      const events = await load()
      await mkdir(path.dirname(file), { recursive: true })
      await appendFile(file, `${JSON.stringify(full)}\n`)
      events.push(full)
      bump('events')
      return full
    })
    writing = next.catch(() => undefined)
    return next
  }

  return {
    append,
    // For callers whose own work must not fail when the log cannot be written.
    note: (event: NewEvent): void => void append(event).catch((error: unknown) => console.error('[pr-review] could not write to the event log', error)),
    all: load,
    select: async (filter: EventFilter): Promise<EventRow[]> => {
      await writing
      return selectEvents(await load(), filter)
    },
    onUndo: (kind: string, handler: UndoHandler): void => void undoers.set(kind, handler),
    undo: async (id: string): Promise<{ text: string }> => {
      await writing
      const events = await load()
      const event = events.find((candidate) => candidate.id === id)
      if (!event) throw new HttpError(404, 'That event is not in the log')
      const handler = event.undo ? undoers.get(event.undo.kind) : undefined
      if (!event.undo || !handler) throw new HttpError(409, 'This cannot be undone from here')
      if (undoing.has(id) || undoneTimes(events).has(id)) throw new HttpError(409, 'It was undone already')
      undoing.add(id)
      try {
        const text = await handler(event.undo.data)
        await append({ type: UNDONE, text, ticket: event.ticket, item: event.item, pr: event.pr, where: event.where, data: { of: id } })
        return { text }
      } finally {
        undoing.delete(id)
      }
    },
    // One at a time: two pages asking at once must not both note the same row.
    trackBlocked: (rows: BlockedRow[]): Promise<void> => {
      const next = tracking.then(() => track(rows))
      tracking = next.catch(() => undefined)
      return next
    },
  }

  async function track(rows: BlockedRow[]): Promise<void> {
    const open = openBlocked(await load())
    const { entered, left } = blockedChanges(open, rows.map((row) => row.key))
    const known = new Map(rows.map((row) => [row.key, row]))
    await Promise.all([
      ...entered.map((key) => append({ type: 'blocked.entered', by: 'app', text: known.get(key)?.title ?? key, item: known.get(key)?.item, data: { key } })),
      ...left.map((key) => append({ type: 'blocked.left', by: 'app', text: key, data: { key } })),
    ])
  }
}

export const events = createEventLog(path.join(DATA_DIR, 'events.jsonl'))

const PR_KEY = /^[\w.-]+\/[\w.-]+#\d+$/
const WEEK_MS = 7 * 24 * 60 * 60 * 1000
const MAX_CLICKS = 500

const requireClicks = (body: Record<string, unknown>): { pr: string; count: number } => {
  const pr = typeof body.pr === 'string' ? body.pr.toLowerCase() : ''
  const count = Number(body.count)
  if (!PR_KEY.test(pr) || !Number.isInteger(count) || count < 1 || count > MAX_CLICKS) throw new HttpError(400, 'Not a click count')
  return { pr, count }
}

const filterOf = (params: URLSearchParams): EventFilter => {
  const by = params.get('by')
  const limit = Number(params.get('limit') ?? 200)
  return {
    since: params.get('since') ?? undefined,
    types: params.get('types')?.split(',').filter(Boolean),
    ticket: params.get('ticket') ?? undefined,
    item: params.get('item') ?? undefined,
    pr: params.get('pr')?.toLowerCase(),
    by: by === 'you' || by === 'app' ? by : undefined,
    limit: Number.isInteger(limit) && limit > 0 ? Math.min(limit, 1000) : 200,
  }
}

// Set by the hub, which itself writes to this log.
let readMerges: () => Promise<MergedTicket[]> = () => Promise.resolve([])
export const readMergesWith = (read: typeof readMerges): void => {
  readMerges = read
}

export const eventsRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  if (url.pathname === '/events' && method === 'GET') return { events: await events.select(filterOf(url.searchParams)) }
  if (url.pathname === '/events/undo' && method === 'POST') return events.undo(String((await body()).id ?? ''))
  if (url.pathname === '/events/clicks' && method === 'POST') {
    const { pr, count } = requireClicks(await body())
    await events.append({ type: 'clicks', text: `${count} clicks`, pr, data: { count } })
    return { saved: true }
  }
  if (url.pathname === '/events/measures' && method === 'GET') {
    const now = Date.now()
    const [all, merges] = await Promise.all([events.all(), readMerges().catch(() => [])])
    const week = (back: number) => measuresOf(all, new Date(now - (back + 1) * WEEK_MS).toISOString(), new Date(now - back * WEEK_MS + 1).toISOString(), merges)
    return { thisWeek: week(0), lastWeek: week(1) }
  }
  throw new HttpError(404, 'Unknown events route')
}
