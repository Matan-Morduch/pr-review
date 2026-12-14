import type { InboxRow } from '../inboxTypes'
import type { Named } from '../projectOf'

export const NO_PROJECT = 'none'
export const FILTER_PARAM = 'in'

export interface ProjectChoice {
  value: string
  id: string
  name: string
  blocked: number
  fresh: number
}

type Placed = Pick<InboxRow, 'project' | 'place'>

export const choiceOf = (row: Placed): string => row.project ?? NO_PROJECT

const none: Named = { id: '', name: 'No project' }

// Only projects with rows, the one that holds up most first. "No project" is last: it is what is left over.
export const projectChoices = (blocked: readonly Placed[], fresh: readonly Placed[]): ProjectChoice[] => {
  const found = new Map<string, ProjectChoice>()
  const count = (row: Placed, what: 'blocked' | 'fresh') => {
    const value = choiceOf(row)
    const before = found.get(value) ?? { value, ...(row.place.project ?? none), blocked: 0, fresh: 0 }
    found.set(value, { ...before, [what]: before[what] + 1 })
  }
  for (const row of blocked) count(row, 'blocked')
  for (const row of fresh) count(row, 'fresh')
  return [...found.values()].sort((left, right) => Number(left.value === NO_PROJECT) - Number(right.value === NO_PROJECT) || right.blocked - left.blocked || right.fresh - left.fresh || (left.name || left.id).localeCompare(right.name || right.id))
}

export const countText = ({ blocked, fresh }: Pick<ProjectChoice, 'blocked' | 'fresh'>): string => [blocked > 0 && `${blocked} blocked`, fresh > 0 && `${fresh} new`].filter(Boolean).join(' · ') || 'nothing now'

// The sidebar and the tab always count every project, so a filtered page says it counts a part of that.
export const headerText = (shown: { blocked: number; fresh: number }, all: { blocked: number; fresh: number }, isFiltered: boolean): string =>
  isFiltered ? `${shown.blocked} of ${all.blocked} blocked on you · ${shown.fresh} of ${all.fresh} new` : `${all.blocked} blocked on you · ${all.fresh} new`

// The path beside the title names the project already.
export const titleInPlace = (title: string, { project, sub }: InboxRow['place']): string => {
  const what = title.split(' · ')[0]
  const named = `${what} · ${project?.name || project?.id}`
  if (sub || !project || (title !== named && !title.startsWith(`${named} · `))) return title
  return what + title.slice(named.length)
}
