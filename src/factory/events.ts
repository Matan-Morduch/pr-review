export type Actor = 'you' | 'app'

export interface UndoAction {
  kind: string
  data: Record<string, string>
}

export interface AppEvent {
  id: string
  at: string
  type: string
  by: Actor
  text: string
  ticket?: string
  item?: string
  pr?: string
  url?: string
  where?: 'linear' | 'github' | 'slack' | 'app'
  data?: Record<string, string | number | boolean | null>
  undo?: UndoAction
}

export interface EventRow extends AppEvent {
  undoneAt: string | null
}

export interface EventFilter {
  since?: string
  types?: string[]
  ticket?: string
  item?: string
  pr?: string
  by?: Actor
  limit?: number
}

export const UNDONE = 'undone'
// Counting events: kept for the measures, never shown as news.
export const QUIET_TYPES = new Set(['clicks', 'blocked.entered', 'blocked.left', 'run.started', 'run.finished', 'run.double', UNDONE])

export const parseEvents = (text: string): AppEvent[] =>
  text.split('\n').flatMap((line): AppEvent[] => {
    if (!line.trim()) return []
    try {
      const event = JSON.parse(line) as AppEvent
      return typeof event.id === 'string' && typeof event.type === 'string' && !Number.isNaN(Date.parse(event.at)) ? [event] : []
    } catch {
      return []
    }
  })

export const undoneTimes = (events: AppEvent[]): Map<string, string> =>
  new Map(events.filter((event) => event.type === UNDONE && typeof event.data?.of === 'string').map((event) => [String(event.data?.of), event.at]))

export const selectEvents = (events: AppEvent[], filter: EventFilter): EventRow[] => {
  const undone = undoneTimes(events)
  const since = filter.since ? Date.parse(filter.since) : 0
  const found = events.filter(
    (event) =>
      Date.parse(event.at) >= since &&
      (filter.types ? filter.types.some((type) => event.type === type || event.type.startsWith(`${type}.`)) : !QUIET_TYPES.has(event.type)) &&
      (!filter.ticket || event.ticket === filter.ticket) &&
      (!filter.item || event.item === filter.item) &&
      (!filter.pr || event.pr === filter.pr) &&
      (!filter.by || event.by === filter.by),
  )
  return found.slice(-(filter.limit ?? 200)).map((event) => ({ ...event, undoneAt: undone.get(event.id) ?? null }))
}

export const blockedChanges = (open: ReadonlyMap<string, string>, now: string[]): { entered: string[]; left: string[] } => {
  const current = new Set(now)
  return { entered: [...current].filter((key) => !open.has(key)), left: [...open.keys()].filter((key) => !current.has(key)) }
}

export const openBlocked = (events: AppEvent[]): Map<string, string> => {
  const open = new Map<string, string>()
  for (const event of events) {
    const key = event.data?.key
    if (typeof key !== 'string') continue
    if (event.type === 'blocked.entered') open.set(key, event.at)
    if (event.type === 'blocked.left') open.delete(key)
  }
  return open
}

export interface PolicyRow {
  project: string
  action: string
}
// Which row of the Autopilot table did it. Only what Autopilot does carries one.
export const policyOfEvent = (event: Pick<AppEvent, 'data'>): PolicyRow | null => (typeof event.data?.project === 'string' && typeof event.data.action === 'string' ? { project: event.data.project, action: event.data.action } : null)
