import type { ActionId } from './autopilot'
import type { Candidate, Doing } from './autopilotWork'

export interface WorkHours {
  // 0 is Sunday.
  days: number[]
  from: string
  to: string
  zone: string
}
export const START_WORK_HOURS: WorkHours = { days: [0, 1, 2, 3, 4], from: '09:00', to: '18:00', zone: 'Asia/Jerusalem' }

export const SEND_WAIT_MS = 10 * 60_000
const STEP_MS = 60_000
const WEEK_MS = 8 * 24 * 60 * STEP_MS

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const formatters = new Map<string, Intl.DateTimeFormat>()
const formatterOf = (zone: string): Intl.DateTimeFormat => {
  const known = formatters.get(zone)
  if (known) return known
  const made = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  formatters.set(zone, made)
  return made
}

export const inWorkHours = (hours: WorkHours, at: number): boolean => {
  const parts = Object.fromEntries(formatterOf(hours.zone).formatToParts(at).map((part) => [part.type, part.value]))
  const time = `${parts.hour}:${parts.minute}`
  return hours.days.includes(DAY_NAMES.indexOf(parts.weekday)) && time >= hours.from && time < hours.to
}

export const nextWorkTime = (hours: WorkHours, from: number): number => {
  if (inWorkHours(hours, from)) return from
  for (let at = Math.ceil(from / STEP_MS) * STEP_MS; at < from + WEEK_MS; at += STEP_MS) if (inWorkHours(hours, at)) return at
  return from + WEEK_MS
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
export const cleanWorkHours = (value: unknown, before: WorkHours): WorkHours | null => {
  if (value === undefined) return before
  const given = value as Partial<WorkHours> | null
  if (!given || !Array.isArray(given.days) || typeof given.from !== 'string' || typeof given.to !== 'string') return null
  const days = [...new Set(given.days)].filter((day) => Number.isInteger(day) && day >= 0 && day <= 6).sort()
  if (days.length === 0 || days.length !== given.days.length || !TIME.test(given.from) || !TIME.test(given.to) || given.from >= given.to) return null
  return { days, from: given.from, to: given.to, zone: before.zone }
}

export type SendState = 'waiting' | 'sent' | 'cancelled' | 'gone'

export interface SendItem {
  id: string
  key: string
  action: ActionId
  project: string
  subject: string
  title: string
  why: string
  doing: Doing
  // A message to a person also waits for work hours; a new ticket does not.
  message: boolean
  queuedAt: string
  state: SendState
  settledAt?: string
}

export interface SendRow extends SendItem {
  sendAt: string
}

export const waitsToSend = ({ doing }: Pick<Candidate, 'doing'>): 'message' | 'ticket' | null => {
  if (doing.type === 'comment') return 'message'
  if (doing.type !== 'job') return null
  return doing.request.kind === 'handover' ? 'message' : doing.request.kind === 'ticket' ? 'ticket' : null
}

export const sendItemOf = ({ key, action, project, subject, title, why, doing }: Candidate, id: string, now: string): SendItem => ({ id, key, action, project, subject, title, why, doing, message: waitsToSend({ doing }) === 'message', queuedAt: now, state: 'waiting' })

export const sendAtOf = (item: Pick<SendItem, 'queuedAt' | 'message'>, hours: WorkHours): number => {
  const waited = Date.parse(item.queuedAt) + SEND_WAIT_MS
  return item.message ? nextWorkTime(hours, waited) : waited
}

// A message that became due at 17:59 must still not leave at night, so the hours are read again at the moment of sending.
export const isDue = (item: SendItem, hours: WorkHours, now: number): boolean => item.state === 'waiting' && sendAtOf(item, hours) <= now && (!item.message || inWorkHours(hours, now))

const KEEP_SETTLED = 300
export const keptItems = (items: readonly SendItem[]): SendItem[] => {
  const old = new Set(items.filter((item) => item.state !== 'waiting').slice(0, -KEEP_SETTLED))
  return items.filter((item) => !old.has(item))
}
