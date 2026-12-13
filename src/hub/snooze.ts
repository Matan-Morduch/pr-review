export const MAX_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000

const HOUR_MS = 60 * 60 * 1000
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export interface SnoozeChoice {
  label: string
  until: string
}

const pad = (value: number) => String(value).padStart(2, '0')
const clock = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`
const morningIn = (now: Date, days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 9)

export const latestSnooze = (now: Date): Date => new Date(now.getTime() + MAX_SNOOZE_MS)

export const clampSnooze = (until: Date, now: Date): Date | null => {
  if (!Number.isFinite(until.getTime()) || until.getTime() <= now.getTime()) return null
  return until.getTime() > now.getTime() + MAX_SNOOZE_MS ? latestSnooze(now) : until
}

export const snoozeChoices = (now: Date): SnoozeChoice[] => {
  const at = (label: string, date: Date): SnoozeChoice => ({ label, until: date.toISOString() })
  const days = [2, 3, 5].map((count) => morningIn(now, count))
  return [
    at('1 hour', new Date(now.getTime() + HOUR_MS)),
    at('3 hours', new Date(now.getTime() + 3 * HOUR_MS)),
    at('Tomorrow 9:00', morningIn(now, 1)),
    ...days.map((date) => at(`${DAY_NAMES[date.getDay()]} 9:00`, date)),
    at('7 days', latestSnooze(now)),
  ]
}

export const snoozeNote = (until: string, now: Date): string => {
  const date = new Date(until)
  const sameDay = date.toDateString() === now.toDateString()
  return `snoozed till ${sameDay ? '' : `${DAY_NAMES[date.getDay()]} `}${clock(date)}`
}

export const toLocalInput = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${clock(date)}`

export const snoozesEnded = (marks: Record<string, { snoozed?: string }>, from: number, to: number): boolean =>
  Object.values(marks).some(({ snoozed }) => snoozed !== undefined && Date.parse(snoozed) > from && Date.parse(snoozed) <= to)
