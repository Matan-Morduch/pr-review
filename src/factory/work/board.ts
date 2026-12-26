import type { InboxRow, InboxTone, InboxView } from '../inboxTypes'
import { isItemDone } from '../itemDone'
import type { WorkItemView } from '../itemTypes'
import type { Named, Place, Places } from '../projectOf'
import { featureId } from '../ids'
import { NO_PROJECT } from '../inbox/projectFilter'

export type BoardRows = Pick<InboxView, 'blocked' | 'fresh'> & Partial<Pick<InboxView, 'holds'>>

// One project with everything it needs from you. `Other` holds what belongs to no project.
export interface RowGroup {
  key: string
  project: Named | null
  rows: InboxRow[]
  blocked: number
  holds: number
  // Its own open work that no row speaks for.
  items: WorkItemView[]
}

export interface ItemGroupLine {
  key: string
  project: Named | null
  items: WorkItemView[]
}

export interface Board {
  needs: RowGroup[]
  other: RowGroup | null
  fresh: RowGroup[]
  working: ItemGroupLine[]
  waiting: ItemGroupLine[]
  quiet: ItemGroupLine[]
}

const grouped = ({ blocked, fresh, holds = {} }: BoardRows): RowGroup[] => {
  const groups = new Map<string, RowGroup>()
  for (const row of [...blocked, ...fresh]) {
    const key = row.project ?? NO_PROJECT
    const group = groups.get(key) ?? { key, project: row.project === null ? null : (row.place.project ?? { id: row.project, name: '' }), rows: [], blocked: 0, holds: holds[key] ?? 0, items: [] }
    group.rows.push(row)
    if (row.bucket === 'blocked') group.blocked += 1
    groups.set(key, group)
  }
  return [...groups.values()]
}

// The project that holds back the most first. Equal ones stay in the order of their first row, which the server sorted.
const heaviestFirst = (left: RowGroup, right: RowGroup) => right.holds - left.holds || right.blocked - left.blocked

export const rowGroups = (rows: BoardRows): Pick<Board, 'needs' | 'other' | 'fresh'> => {
  const all = grouped(rows)
  const projects = all.filter((group) => group.project !== null).sort(heaviestFirst)
  const other = all.find((group) => group.project === null) ?? null
  // Escalations come from people, so they stand before what a monitor posted.
  const alertsInOrder = other && { ...other, rows: other.rows.map((row, at) => ({ row, at })).sort((left, right) => Number(right.row.bucket === 'blocked') - Number(left.row.bucket === 'blocked') || Number(right.row.escalation === true) - Number(left.row.escalation === true) || left.at - right.at).map(({ row }) => row) }
  return { needs: projects.filter((group) => group.blocked > 0), other: alertsInOrder, fresh: projects.filter((group) => group.blocked === 0) }
}

// The rows from top to bottom as the page has them, for the keys that go from one to the next on any page.
export const rowsInOrder = (rows: BoardRows): InboxRow[] => {
  const { needs, other, fresh } = rowGroups(rows)
  return [...needs, ...(other ? [other] : []), ...fresh].flatMap((group) => group.rows)
}

/* ---------- what an open project shows ---------- */

const TO_READ = new Set<InboxRow['rule']>(['review', 'changed'])
export const isToRead = (row: InboxRow) => TO_READ.has(row.rule) && row.pr !== null
const NEWS = 3
const OTHERS = 5

// Pull requests are read one after the other, so only the next one has a line; the others and most of the news wait behind "Show more".
// What belongs to no project has no order of its own, so there it is simply the first ones.
export const shownRows = (group: Pick<RowGroup, 'rows' | 'project'>, whole: boolean): { shown: InboxRow[]; more: InboxRow[] } => {
  if (whole) return { shown: group.rows, more: [] }
  if (group.project === null) return group.rows.length < OTHERS + 2 ? { shown: group.rows, more: [] } : { shown: group.rows.slice(0, OTHERS), more: group.rows.slice(OTHERS) }
  const next = group.rows.find(isToRead)
  const news = new Set(group.rows.filter((row) => row.bucket === 'new' && !isToRead(row)).slice(0, NEWS))
  const isShown = (row: InboxRow) => row === next || news.has(row) || (row.bucket === 'blocked' && !isToRead(row))
  const more = group.rows.filter((row) => !isShown(row))
  // One line saves nothing when it hides one line.
  return more.length < 2 ? { shown: group.rows, more: [] } : { shown: group.rows.filter(isShown), more }
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
const QUESTIONS = new Set<InboxRow['rule']>(['question', 'decision', 'proposal', 'alert', 'session'])

// "2 questions · 3 pull requests to read · blocks 11 parts"
export const groupText = ({ rows, holds }: Pick<RowGroup, 'rows' | 'holds'>): string => {
  const stopped = rows.filter((row) => row.tone === 'stopped')
  const merges = stopped.filter((row) => row.rule === 'merge-stopped').length
  const rest = rows.filter((row) => row.tone !== 'stopped')
  const read = rest.filter(isToRead).length
  const replies = rest.filter((row) => row.rule === 'replies').length
  const questions = rest.filter((row) => QUESTIONS.has(row.rule)).length
  const others = rest.filter((row) => !isToRead(row) && row.rule !== 'replies' && !QUESTIONS.has(row.rule))
  const news = others.filter((row) => row.bucket === 'new').length
  const more = others.length - news
  return [merges > 0 && `${plural(merges, 'merge')} stopped`, stopped.length > merges && `${stopped.length - merges} stopped`, questions > 0 && plural(questions, 'question'), replies > 0 && plural(replies, 'reply to read', 'replies to read'), read > 0 && plural(read, 'pull request to read', 'pull requests to read'), more > 0 && `${more} more`, news > 0 && `${news} new`, holds > 0 && `blocks ${plural(holds, 'part')}`].filter(Boolean).join(' · ')
}

export const groupTone = (rows: readonly Pick<InboxRow, 'tone'>[]): InboxTone => (rows.some((row) => row.tone === 'stopped') ? 'stopped' : rows.some((row) => row.tone === 'you') ? 'you' : 'moving')

/* ---------- the open work beside the rows ---------- */

export const placeOfItem = (item: Pick<WorkItemView, 'ticket' | 'project'>, places: Pick<Places, 'of'>): Place => (item.ticket ? places.of(item.ticket, item.project) : item.project ? places.of(item.project) : { project: null, sub: null })

const isProjectItself = (item: WorkItemView, project: Named | null) => project !== null && (item.id === featureId(project.id) || item.aliases.includes(featureId(project.id)))

// Every open item is in exactly one place: in the list that says who has the next step, or with the rows of its project.
export const boardOf = (rows: BoardRows, items: readonly WorkItemView[], places: Pick<Places, 'of'>): Board => {
  const { needs, other, fresh } = rowGroups(rows)
  const withRows = new Map([...needs, ...fresh].map((group) => [group.key, group]))
  const told = new Set([...rows.blocked, ...rows.fresh].map((row) => row.item))
  const lines = new Map<string, ItemGroupLine>()
  for (const item of items) {
    if (isItemDone(item) || [item.id, ...item.aliases].some((id) => told.has(id))) continue
    const { project } = placeOfItem(item, places)
    const group = project && withRows.get(project.id)
    // What Claude does and what others owe you is said in its own list, also for a project that needs you.
    if (group && !['app', 'others'].includes(item.next.who)) {
      if (!isProjectItself(item, project)) group.items.push(item)
      continue
    }
    const key = project?.id ?? item.id
    const line = lines.get(key) ?? { key, project, items: [] }
    // The project speaks for itself first.
    line.items = isProjectItself(item, project) ? [item, ...line.items] : [...line.items, item]
    lines.set(key, line)
  }
  const newest = (left: ItemGroupLine, right: ItemGroupLine) => (right.items[0].updatedAt ?? '').localeCompare(left.items[0].updatedAt ?? '')
  const all = [...lines.values()].sort(newest)
  const whoOf = (line: ItemGroupLine) => (line.items.some((item) => item.next.who === 'app') ? 'app' : line.items.some((item) => item.next.who === 'others') ? 'others' : 'quiet')
  return { needs, other, fresh, working: all.filter((line) => whoOf(line) === 'app'), waiting: all.filter((line) => whoOf(line) === 'others'), quiet: all.filter((line) => whoOf(line) === 'quiet') }
}

// An answer you wait for has a line of its own, which says who and since when. Its item is not told a second time.
export const withoutWaited = <T extends Pick<WorkItemView, 'ticket' | 'next'>>(items: readonly T[], tickets: ReadonlySet<string>): T[] => items.filter((item) => !(item.next.who === 'others' && item.ticket !== null && tickets.has(item.ticket)))

// The item a line speaks with: the one that has the next step of that list.
export const speakerOf = (line: ItemGroupLine, who: 'app' | 'others' | null): WorkItemView => line.items.find((item) => item.next.who === who) ?? line.items[0]

/* ---------- open and closed projects ---------- */

export const readOpen = (stored: string | null): Record<string, boolean> => {
  try {
    const value: unknown = JSON.parse(stored ?? '{}')
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean')) : {}
  } catch {
    return {}
  }
}
