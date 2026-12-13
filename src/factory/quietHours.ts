export interface QuietHours {
  on: boolean
  from: string
  to: string
  zone: string
}

export const START_QUIET_HOURS: QuietHours = { on: true, from: '20:00', to: '08:00', zone: 'Asia/Jerusalem' }

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

const isZone = (value: unknown): value is string => {
  if (typeof value !== 'string' || value === '') return false
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: value })
    return true
  } catch {
    return false
  }
}

export const readQuietHours = (value: unknown): QuietHours => {
  const given = (typeof value === 'object' && value !== null ? value : {}) as Partial<QuietHours>
  const time = (one: unknown, fallback: string) => (typeof one === 'string' && TIME.test(one) ? one : fallback)
  return { on: given.on !== false, from: time(given.from, START_QUIET_HOURS.from), to: time(given.to, START_QUIET_HOURS.to), zone: isZone(given.zone) ? given.zone : START_QUIET_HOURS.zone }
}

const timeIn = (zone: string, at: number): string => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at)

export const isQuiet = (hours: QuietHours, at: number): boolean => {
  if (!hours.on || hours.from === hours.to) return false
  const time = timeIn(hours.zone, at)
  return hours.from < hours.to ? time >= hours.from && time < hours.to : time >= hours.from || time < hours.to
}

export const quietText = (hours: QuietHours): string => (hours.on ? `${hours.from} to ${hours.to}` : 'Off')
