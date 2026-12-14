import { deskKeyOf, type DeskArea, type DeskGroup, type DeskItem, type DeskKind, type DeskMarks } from '../hub/desk'
import { snoozeNote } from '../hub/snooze'
import type { NeedsYou } from '../work/today'
import type { Inbox, InboxRow, InboxRule, SnoozedRow } from './inboxTypes'

// The old pages show the same rows as the Inbox. Nothing here decides what needs you.

const KIND: Partial<Record<InboxRule, DeskKind>> = { alert: 'investigation', improvement: 'improvement', 'wait-over': 'wait', answer: 'orchestrator', report: 'devtest', 'new-bug': 'bug', 'failed-check': 'bug' }
const ON_DESK = 'in:'
const MAX_SIG = 600

export const inboxKeyOf = (deskKey: string): string | null => (deskKey.startsWith(ON_DESK) ? deskKey.slice(ON_DESK.length) : null)
export const deskKeyOfRow = (row: Pick<InboxRow, 'key'>): string => `${ON_DESK}${row.key}`
export const deskSigOf = (row: Pick<InboxRow, 'signature'>): string => row.signature.slice(0, MAX_SIG)

const openOf = (row: InboxRow): string => [row.primary, ...row.secondary].find((action) => action.href)?.href ?? '?agents=1'
const pageOf = (row: InboxRow): string | null => deskKeyOf(openOf(row)) ?? row.deskKey

const noteOf = (row: InboxRow) => [row.what === row.name ? '' : row.what, row.blocksText, row.pr ? '' : row.detail].filter(Boolean).join(' · ')

const isSnoozed = (row: InboxRow | SnoozedRow): row is SnoozedRow => 'untilWhat' in row

export const deskFromInbox = (inbox: Inbox, legacy: readonly DeskItem[], marks: DeskMarks, order: readonly string[], now: Date): DeskItem[] => {
  const areas = new Map<string, DeskArea>(legacy.map((item) => [item.key, item.area]))
  const itemOf = (row: InboxRow | SnoozedRow, group: DeskGroup): DeskItem => {
    const until = isSnoozed(row) ? row.until : null
    const page = pageOf(row)
    const sig = deskSigOf(row)
    return {
      key: deskKeyOfRow(row),
      ...(page ? { page } : {}),
      kind: row.pr ? 'pr' : (KIND[row.rule] ?? (row.item.startsWith('bug:') ? 'bug' : 'work')),
      project: row.project ?? '',
      code: row.pr ? `#${row.pr.number}` : (row.project ?? row.place.sub?.id ?? ''),
      title: row.name || row.what,
      href: openOf(row),
      group,
      note: until ? snoozeNote(until, now) : noteOf(row),
      fresh: group === 'you' && (page === null || marks.marks[page]?.seen !== sig),
      sig,
      at: row.since ?? '',
      snoozed: until !== null,
      ...(until ? { snoozedUntil: until } : {}),
      area: areas.get(row.deskKey ?? '') ?? 'other',
    }
  }
  const working = new Set(legacy.filter((item) => item.group === 'working').map((item) => item.key))
  const rows = [
    ...inbox.blocked.map((row) => itemOf(row, 'you')),
    ...inbox.fresh.filter((row) => !row.deskKey || !working.has(row.deskKey)).map((row) => itemOf(row, 'new')),
    ...inbox.later.snoozed.map((row) => itemOf(row, row.until ? 'parked' : 'ignored')),
    ...inbox.later.muted.map((row) => itemOf(row, 'ignored')),
  ]
  const shown = new Set([...inbox.blocked, ...inbox.fresh, ...inbox.later.snoozed, ...inbox.later.muted, ...inbox.later.waiting].flatMap((row) => row.deskKey ?? []))
  const rest = legacy.filter((item) => item.group === 'working' || (item.group === 'parked' && !item.snoozed && !shown.has(item.key)))
  const rank = (project: string) => (project === '' ? order.length + 1 : order.includes(project) ? order.indexOf(project) : order.length)
  return [...rows, ...rest].map((item, at) => ({ item, at })).sort((left, right) => rank(left.item.project) - rank(right.item.project) || left.at - right.at).map(({ item }) => item)
}

export const onPage = (item: Pick<DeskItem, 'key' | 'page'>, page: string | null): boolean => page !== null && (item.page ?? item.key) === page

// The Desk of the old pages sorts by area and project; whoever looks at the Inbox expects the next key to follow its rows.
export const inInboxOrder = (items: readonly DeskItem[], inbox: Pick<Inbox, 'blocked' | 'fresh'>): DeskItem[] => {
  const byKey = new Map(items.map((item) => [item.key, item]))
  return [...inbox.blocked, ...inbox.fresh].flatMap((row) => byKey.get(deskKeyOfRow(row)) ?? [])
}

// One PR can have two rows. Going to the next thing goes to the next page, else the key would stop at the second row for ever.
export const onePerPage = (items: readonly DeskItem[]): DeskItem[] => {
  const seen = new Set<string>()
  return items.filter((item) => {
    const page = item.page ?? item.key
    return seen.has(page) ? false : (seen.add(page), true)
  })
}

// A PR row repeats the PR's title in its detail; a list that shows the title already does not need it twice.
export const restOfDetail = (row: InboxRow) => (row.detail === row.name ? '' : row.name && row.detail.startsWith(`${row.name} · `) ? row.detail.slice(row.name.length + 3) : row.detail)

export const needsYouOf = (rows: readonly InboxRow[]): NeedsYou[] =>
  rows.map((row) => ({ key: row.key, what: row.what, title: row.name || row.what, detail: [row.blocksText, restOfDetail(row)].filter(Boolean).join(' · '), href: openOf(row), action: row.primary.kind === 'request' ? 'Open' : row.primary.label, at: row.since ?? '' }))

export const blockedProjects = (inbox: Inbox | null): ReadonlySet<string> => new Set((inbox?.blocked ?? []).flatMap((row) => row.project ?? []))

export const blockedMerges = (inbox: Inbox | null): number => (inbox?.blocked ?? []).filter((row) => row.secondary.some((action) => action.request?.path.startsWith('/api/merge-queue'))).length

export const blockedAlerts = (inbox: Inbox | null): number => (inbox?.blocked ?? []).filter((row) => row.rule === 'alert').length

const JOB_ROW = /^(?:job|check|decide):(.+)$/
const jobIdOf = (row: InboxRow) => JOB_ROW.exec(row.key)?.[1] ?? null

export const blockedJobs = (inbox: Inbox | null): number => (inbox?.blocked ?? []).filter((row) => jobIdOf(row) !== null).length

export const coveredNotice = (id: string, blocked: readonly InboxRow[]): boolean =>
  blocked.some((row) => id === `job:${jobIdOf(row)}` || (row.pr !== null && id.toLowerCase() === `merge:${row.pr.id.slice(3)}`))
