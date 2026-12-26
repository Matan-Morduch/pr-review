import { parsePrRef } from '../lib/prRef'
import { type AppEvent } from './events'
import type { InboxRow } from './inboxTypes'
import { isQuiet, type QuietHours } from './quietHours'
import { itemLink, placeLink, prLink } from './shell/routes'

export const ONCE_IN_MS = 10 * 60_000
const LINES = 3
const LISTED = 5

export interface Entered {
  key: string
  subject: string
  at: number
}

export interface NotifyInput {
  blocked: readonly InboxRow[]
  // Every row that became blocked lately, the ones that left again too.
  entered: readonly Entered[]
  // Where this Mac's last answer ended. Null on its first question: it starts from here and tells nothing old.
  since: number | null
  now: number
  // The page you have in front of you, as the part of its address after the ?. Null: you look at something else.
  viewing: string | null
  on: boolean
  quietHours: QuietHours
}

export interface Notice {
  // The same subject replaces its older notification instead of piling up.
  id: string
  title: string
  body: string
  link: string
}

export interface Notifications {
  count: number
  until: string
  notice: Notice | null
  blocked: { title: string; link: string }[]
}

type Target = Pick<InboxRow, 'item' | 'pr' | 'primary'>

export const linkOf = (row: Target): string => row.primary.href ?? (row.pr ? prLink(row.pr.repo, row.pr.number) : itemLink(row.item))

const SUBJECTS = ['item', 'work', 'agent', 'project', 'merge', 'start'] as const

// A tab that was open before the Inbox became part of Work still says "inbox".
const isOnWork = (here: URLSearchParams) => here.get('at') === 'inbox' || (here.get('at') === 'work' && !here.has('view') && !here.has('check') && ['bug', null].includes(here.get('filter')))

export const isLookingAt = (row: Target, viewing: string | null, defaultRepo = 'anchor-g/mono'): boolean => {
  if (viewing === null) return false
  const here = new URLSearchParams(viewing)
  if (isOnWork(here) || here.get('item') === row.item) return true
  const pr = parsePrRef(here.get('pr') ?? '', defaultRepo)
  if (pr) return row.pr !== null && row.pr.number === pr.number && row.pr.repo.toLowerCase() === `${pr.owner}/${pr.repo}`.toLowerCase()
  const there = new URLSearchParams(linkOf(row))
  const name = SUBJECTS.find((one) => there.has(one))
  return name !== undefined && !there.has('pr') && there.get(name)?.toLowerCase() === here.get(name)?.toLowerCase()
}

export const enteredOf = (events: readonly AppEvent[], after: number): Entered[] =>
  events.flatMap((event): Entered[] => {
    const at = Date.parse(event.at)
    const key = event.data?.key
    return event.type === 'blocked.entered' && typeof key === 'string' && at >= after ? [{ key, subject: event.item ?? key, at }] : []
  })

// The rows worth telling: outside quiet hours, and not a subject that was told in the ten minutes before.
const worthTelling = ({ entered, quietHours }: Pick<NotifyInput, 'entered' | 'quietHours'>): Entered[] => {
  const told = new Map<string, number>()
  return [...entered]
    .sort((left, right) => left.at - right.at)
    .filter(({ subject, at }) => {
      const before = told.get(subject)
      if (isQuiet(quietHours, at) || (before !== undefined && at - before < ONCE_IN_MS)) return false
      told.set(subject, at)
      return true
    })
}

const noticeOf = (rows: readonly InboxRow[]): Notice | null => {
  if (rows.length === 0) return null
  if (rows.length === 1) return { id: rows[0].item, title: rows[0].title, body: rows[0].detail || rows[0].name, link: linkOf(rows[0]) }
  const more = rows.length - LINES
  return {
    id: 'several',
    title: `${rows.length} things are blocked on you`,
    body: [...rows.slice(0, LINES).map((row) => row.title), ...(more > 0 ? [`and ${more} more`] : [])].join('\n'),
    link: placeLink('work'),
  }
}

export const notificationsOf = (input: NotifyInput): Notifications => {
  const { blocked, since, now, viewing, on, quietHours } = input
  const fresh = new Set(worthTelling(input).filter(({ at }) => since !== null && at > since && at <= now).map(({ key }) => key))
  const bySubject = new Map(blocked.filter((row) => fresh.has(row.key) && !isLookingAt(row, viewing)).map((row) => [row.item, row]))
  return {
    count: blocked.length,
    until: new Date(now).toISOString(),
    notice: on && !isQuiet(quietHours, now) ? noticeOf([...bySubject.values()]) : null,
    blocked: blocked.slice(0, LISTED).map((row) => ({ title: row.title, link: linkOf(row) })),
  }
}
