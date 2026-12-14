import { AREA_LABEL, type DeskItem, type ProjectAreas, projectArea } from '../../hub/desk'
import { type PrStatus, STATUS_LABEL } from '../../hub/hub'
import { shortPrTitle } from '../../lib/prTitle'
import { timeAgo } from '../../lib/time'
import type { ItemGroup, ItemTone, WorkItemView } from '../itemTypes'

export const WORK_VIEWS = { items: 'Items', projects: 'Projects', pulls: 'Pull requests', tickets: 'Tickets for you' } as const
export type WorkView = keyof typeof WORK_VIEWS
export const viewOf = (text: string): WorkView => (text in WORK_VIEWS ? (text as WorkView) : 'items')

export const FILTERS = { you: 'Next: you', app: 'Next: app', others: 'Next: others', feature: 'Features', bug: 'Bugs', alert: 'Alerts', task: 'Tasks', idea: 'Ideas', 'this-app': 'This app', archived: 'Archived' } as const
export type Filter = keyof typeof FILTERS
export const FILTER_IDS = Object.keys(FILTERS) as Filter[]

const WHO = new Set<Filter>(['you', 'app', 'others'])
const KINDS = new Set<Filter>(['feature', 'bug', 'alert', 'task', 'idea'])

export const readFilters = (stored: string | null): Filter[] => {
  try {
    const value: unknown = JSON.parse(stored ?? '[]')
    return Array.isArray(value) ? FILTER_IDS.filter((id) => value.includes(id)) : []
  } catch {
    return []
  }
}

// "This app" and "Archived" are lists of their own; who and kind combine.
export const toggleFilter = (on: readonly Filter[], filter: Filter): Filter[] => {
  if (on.includes(filter)) return on.filter((entry) => entry !== filter)
  if (filter === 'this-app' || filter === 'archived') return [filter]
  return [...on.filter((entry) => entry !== 'this-app' && entry !== 'archived'), filter]
}

const IN_SLACK = /^from Slack ?/
const isAlert = (item: WorkItemView) => item.kind === 'bug' && IN_SLACK.test(item.source ?? '')
// Escalations come from people, so they go before what a monitor posted.
const alertRank = (item: WorkItemView) => Number(isAlert(item) && !/escalation/.test(item.source ?? ''))

// Until somebody looks at it, the channel and the age are all that tells one alert from the next.
export const alertLine = (item: WorkItemView, now: number): string => (isAlert(item) ? [item.source?.replace(IN_SLACK, ''), !item.workId && item.updatedAt && timeAgo(item.updatedAt, now)].filter(Boolean).join(' · ') : '')

const matches = (item: WorkItemView, filters: readonly Filter[]): boolean => {
  const who = filters.filter((filter) => WHO.has(filter))
  const kinds = filters.filter((filter) => KINDS.has(filter))
  return (who.length === 0 || who.includes(item.next.who as Filter)) && (kinds.length === 0 || kinds.includes(item.kind) || (kinds.includes('alert') && isAlert(item)))
}

const TONES: ItemTone[] = ['stopped', 'you', 'moving', 'waiting', 'done']
const WHO_ORDER = ['you', 'app', 'others', 'nobody']
const order = (left: WorkItemView, right: WorkItemView): number =>
  WHO_ORDER.indexOf(left.next.who) - WHO_ORDER.indexOf(right.next.who) ||
  TONES.indexOf(left.next.tone) - TONES.indexOf(right.next.tone) ||
  alertRank(left) - alertRank(right) ||
  (right.updatedAt ?? '').localeCompare(left.updatedAt ?? '')

export type Grouped = Record<ItemGroup, WorkItemView[]>

export const groupItems = (items: readonly WorkItemView[], view: 'items' | 'projects', filters: readonly Filter[]): Grouped => {
  const shown = items.filter((item) => (view === 'items' || item.kind === 'feature') && matches(item, filters)).sort(order)
  const of = (group: ItemGroup) => shown.filter((item) => item.group === group)
  return { active: of('active'), waiting: of('waiting'), finished: of('finished'), archived: of('archived') }
}

export const stageLine = (item: WorkItemView): string => {
  const counts = item.track.filter((step) => step.count > 0).map((step) => `${step.label} ${step.count}`)
  const current = item.track.find((step) => step.state === 'current')
  return counts.length > 0 ? counts.join(' · ') : (current?.label ?? 'Finished')
}

// "Other" is most of them, so only the two that matter are said.
export const areaWord = (item: Pick<WorkItemView, 'kind' | 'ticket' | 'project'>, items: DeskItem[], tags: ProjectAreas): string | null => {
  const project = item.kind === 'feature' ? item.ticket : item.project
  if (project === null) return null
  const { area } = projectArea(items, tags, project)
  return area === 'other' ? null : AREA_LABEL[area]
}

export const WHO_WORD = { you: 'You', app: 'App', others: 'Others', nobody: 'Idle' } as const

// "Ready to start" would read as a PR nobody has begun.
export const pullStatus = (status: PrStatus): string => (status === 'ready' ? 'Ready to review' : STATUS_LABEL[status])

// The Inbox row starts with who asks; in a list of requests the pull request comes first.
export const askedRow = (row: { title: string; name: string; since: string | null; pr: { number: number } | null }): { title: string; full: string; detail: string } => {
  const who = /^Review requested by ([^·]+)/.exec(row.title)?.[1].trim()
  return { title: [row.pr && `#${row.pr.number}`, shortPrTitle(row.name)].filter(Boolean).join(' '), full: row.name, detail: [who ? `${who} asked you` : 'you were asked', row.since && timeAgo(row.since)].filter(Boolean).join(' ') }
}

// "26/49 merged", the same two numbers as in the sidebar. What the stack alone counts would be a third one beside them.
export const projectPills = (item: Pick<WorkItemView, 'prCount' | 'machine'>, merged: string | null): string => [merged ?? (item.prCount > 0 && `${item.prCount} PR${item.prCount === 1 ? '' : 's'}`), item.machine].filter(Boolean).join(' · ')
export const withoutMergedCount = (sub: string): string => sub.split(' · ').filter((part) => !/^\d+ merged$/.test(part)).join(' · ')

// A ticket that already is an item here is opened, not started a second time.
export const startedItem = <T extends Pick<WorkItemView, 'ticket' | 'group'>>(items: readonly T[], ticket: string): T | null => items.find((item) => item.ticket === ticket && item.group !== 'archived') ?? null
