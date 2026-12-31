import type { Named, Places } from '../factory/projectOf.ts'

export const PRIORITIES = ['high', 'normal', 'low'] as const
export type Priority = (typeof PRIORITIES)[number]

export const PRIORITY_NAME: Record<Priority, string> = { high: 'High', normal: 'Normal', low: 'Low' }
export const ABOUT_PRIORITY: Record<Priority, string> = {
  high: 'Goes first. Its Claude sessions get the CPU before the other projects, on every machine.',
  normal: 'Shares the CPU equally with the other normal projects.',
  low: 'Gets what the other projects leave over. Runs at full speed when they are quiet.',
}

export const isPriority = (value: unknown): value is Priority => PRIORITIES.includes(value as Priority)

// Only what differs from normal is kept; anything unknown counts as normal.
export type Priorities = Readonly<Record<string, Priority>>

export const priorityOf = (priorities: Priorities, ticket: string | null | undefined): Priority => (ticket && isPriority(priorities[ticket]) ? priorities[ticket] : 'normal')

export const withPriority = (priorities: Priorities, ticket: string, priority: Priority): Priorities => {
  const others = Object.fromEntries(Object.entries(priorities).filter(([known]) => known !== ticket))
  return priority === 'normal' ? others : { ...others, [ticket]: priority }
}

// The project of a piece of work, and the ticket whose priority counts for it: a sub-ticket you gave a priority of its own keeps it.
export const placeInLine = (places: Pick<Places, 'of'>, priorities: Priorities, { ticket, project: under }: { ticket: string | null; project?: string | null }): { project: Named | null; holder: string | null } => {
  const own = ticket ?? under
  const project = own ? places.of(own, under ?? null).project : null
  return { project, holder: ticket && priorities[ticket] ? ticket : (project?.id ?? null) }
}
