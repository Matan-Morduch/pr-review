import { AREA_LABEL, type DeskItem, type ProjectAreas, projectArea } from '../../hub/desk'
import { type HubPr, type PrStatus, STATUS_LABEL } from '../../hub/hub'
import { shortPrTitle } from '../../lib/prTitle'
import { timeAgo } from '../../lib/time'
import type { InboxRow } from '../inboxTypes'
import type { ItemGroup, WorkItemView } from '../itemTypes'
import { prSaid, type Said } from '../shell/sideProjects'

export const WORK_VIEWS = { items: 'Work', pulls: 'Pull requests', tickets: 'Tickets' } as const
export type WorkView = keyof typeof WORK_VIEWS
export const viewOf = (text: string): WorkView => (text in WORK_VIEWS ? (text as WorkView) : 'items')

export const SHOW = { open: 'Everything open', bug: 'Bugs and alerts', finished: 'Finished', archived: 'Archived', 'this-app': 'This app' } as const
export type Show = keyof typeof SHOW

// The address of the old filters still opens a list that has what they had. "Next: you" and the other kinds are all in "Everything open".
export const showOf = (filter: string | null): Show => {
  const asked = (filter ?? '').split(',')
  if (asked.includes('alert')) return 'bug'
  return (['this-app', 'archived', 'finished', 'bug'] as const).find((show) => asked.includes(show)) ?? 'open'
}

export const isBugRow = (row: Pick<InboxRow, 'item' | 'rule'>): boolean => row.item.startsWith('bug:') || row.rule === 'alert' || row.rule === 'new-bug'

const IN_SLACK = /^from Slack ?/
const isAlert = (item: WorkItemView) => item.kind === 'bug' && IN_SLACK.test(item.source ?? '')
// Until somebody looks at it, the channel and the age are all that tells one alert from the next.
export const alertLine = (item: WorkItemView, now: number): string => (isAlert(item) ? [item.source?.replace(IN_SLACK, ''), !item.workId && item.updatedAt && timeAgo(item.updatedAt, now)].filter(Boolean).join(' · ') : '')

export const newestFirst = (items: readonly WorkItemView[], group: ItemGroup): WorkItemView[] => items.filter((item) => item.group === group).sort((left, right) => (right.updatedAt ?? '').localeCompare(left.updatedAt ?? ''))

export const stageLine = (item: WorkItemView): string => item.track.find((step) => step.state === 'current')?.label ?? 'Finished'

// "Other" is most of them, so only the two that matter are said.
export const areaWord = (item: Pick<WorkItemView, 'kind' | 'ticket' | 'project'>, items: DeskItem[], tags: ProjectAreas): string | null => {
  const project = item.kind === 'feature' ? item.ticket : item.project
  if (project === null) return null
  const { area } = projectArea(items, tags, project)
  return area === 'other' ? null : AREA_LABEL[area]
}

// "Ready to start" would read as a PR nobody has begun.
const pullStatus = (status: PrStatus): string => (status === 'ready' ? 'Ready to review' : STATUS_LABEL[status])
// The same words and colour as in the sidebar: a stopped merge is not "Approved by you".
export const pullSaid = (pr: HubPr, said: ReadonlyMap<string, Said>): Said => {
  const found = prSaid(pr, said)
  return found.words === STATUS_LABEL[pr.status] ? { ...found, words: pullStatus(pr.status) } : found
}

// Its row on Work starts with who asks; in a list of requests the pull request comes first.
export const askedRow = (row: { title: string; name: string; since: string | null; pr: { number: number } | null }): { title: string; full: string; detail: string } => {
  const who = /^Review requested by ([^·]+)/.exec(row.title)?.[1].trim()
  return { title: [row.pr && `#${row.pr.number}`, shortPrTitle(row.name)].filter(Boolean).join(' '), full: row.name, detail: [who ? `${who} asked you` : 'you were asked', row.since && timeAgo(row.since)].filter(Boolean).join(' ') }
}

// A ticket that already is an item here is opened, not started a second time.
export const startedItem = <T extends Pick<WorkItemView, 'ticket' | 'group'>>(items: readonly T[], ticket: string): T | null => items.find((item) => item.ticket === ticket && item.group !== 'archived') ?? null
