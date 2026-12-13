import type { EventRow } from '../events'

export const AWAY_AFTER_MS = 30 * 60_000

export interface Visit {
  seenAt: string | null
  awaySince: string | null
}

export const readVisit = (stored: string | null): Visit => {
  try {
    const value = JSON.parse(stored ?? 'null') as Partial<Visit> | null
    const time = (text: unknown) => (typeof text === 'string' && !Number.isNaN(Date.parse(text)) ? text : null)
    return { seenAt: time(value?.seenAt), awaySince: time(value?.awaySince) }
  } catch {
    return { seenAt: null, awaySince: null }
  }
}

// An older absence you did not close yet stays the start, so nothing from it is lost.
export const visitNow = (visit: Visit, now: number): Visit => {
  const wasAway = visit.seenAt !== null && now - Date.parse(visit.seenAt) > AWAY_AFTER_MS
  return { seenAt: new Date(now).toISOString(), awaySince: visit.awaySince ?? (wasAway ? visit.seenAt : null) }
}

const isNews = (event: EventRow) => event.by === 'app' && event.undoneAt === null

export const awayNews = (events: EventRow[]): EventRow[] => events.filter(isNews).reverse()

const named = (names: string[], one: string, many: string): string => (names.length <= 2 ? `${one} ${names.join(' and ')}` : `${one.split(' ')[0]} ${names.length} ${many}`)

export const awayText = (events: EventRow[]): string => {
  const news = events.filter(isNews)
  const fixes = news.filter((event) => event.type === 'job.done' && event.data?.kind === 'fix').length
  const moves = new Map<string, string[]>()
  for (const event of news) {
    if (event.type !== 'ticket.moved' || !event.ticket) continue
    const to = String(event.data?.to ?? 'another state')
    moves.set(to, [...(moves.get(to) ?? []), event.ticket])
  }
  const merged = news.filter((event) => event.type === 'merge.merged' && event.pr).map((event) => `#${event.pr?.split('#')[1]}`)
  const failed = news.filter((event) => event.type === 'job.failed' || event.type === 'merge.stopped').length
  const parts = [
    ...(fixes > 0 ? [`opened ${fixes} draft ${fixes === 1 ? 'fix' : 'fixes'}`] : []),
    ...[...moves].map(([to, tickets]) => `${named([...new Set(tickets)], 'moved', 'tickets')} to ${to}`),
    ...(merged.length > 0 ? [named([...new Set(merged)], 'merged', 'PRs')] : []),
    ...(failed > 0 ? [`${failed} ${failed === 1 ? 'thing' : 'things'} stopped or failed`] : []),
  ]
  if (parts.length === 0) return news.length === 0 ? '' : `The app did ${news.length} ${news.length === 1 ? 'thing' : 'things'} by itself.`
  return `The app ${parts.join(', ')}.`
}
