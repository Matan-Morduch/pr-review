export const PRIORITIES = ['high', 'normal', 'low'] as const
export type Priority = (typeof PRIORITIES)[number]

export const isPriority = (value: unknown): value is Priority => PRIORITIES.includes(value as Priority)

// Only what differs from normal is kept; anything unknown counts as normal.
export type Priorities = Readonly<Record<string, Priority>>

export const priorityOf = (priorities: Priorities, ticket: string | null | undefined): Priority => (ticket && isPriority(priorities[ticket]) ? priorities[ticket] : 'normal')

export const withPriority = (priorities: Priorities, ticket: string, priority: Priority): Priorities => {
  const others = Object.fromEntries(Object.entries(priorities).filter(([known]) => known !== ticket))
  return priority === 'normal' ? others : { ...others, [ticket]: priority }
}
