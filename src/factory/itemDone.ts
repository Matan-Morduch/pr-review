import { bugId, featureId } from './ids'
import type { InboxBucket, InboxRule } from './inboxTypes'
import type { WorkItemView } from './itemTypes'

// The one answer to "is this item over": closed (any outcome, Not a bug included), archived, or its ticket finished in Linear.
export const isItemDone = (item: { group: string }): boolean => item.group === 'archived' || item.group === 'finished'

export const doneItemIds = (items: readonly Pick<WorkItemView, 'id' | 'aliases' | 'group'>[]): Set<string> => new Set(items.filter(isItemDone).flatMap((item) => [item.id, ...item.aliases]))

// A project archived in Settings is done with everything filed under its ticket.
export const idsOfArchivedProjects = (tickets: readonly string[]): string[] => tickets.flatMap((ticket) => [featureId(ticket), bugId(ticket)])

// A ticket another item still works on is not done.
export const doneTickets = (items: readonly Pick<WorkItemView, 'ticket' | 'group'>[]): Set<string> => {
  const open = new Set(items.flatMap((item) => (item.ticket && !isItemDone(item) ? [item.ticket] : [])))
  return new Set(items.flatMap((item) => (item.ticket && isItemDone(item) && !open.has(item.ticket) ? [item.ticket] : [])))
}

// What is left of a done item: its waits, questions, asks and alerts go; a report of a run you can still read stays as a quiet note.
const QUIET: ReadonlySet<InboxRule> = new Set(['report'])
// These are about a done item coming back.
const STAYS: ReadonlySet<InboxRule> = new Set(['reopened', 'reopen-ask'])

export const afterDone =
  (done: ReadonlySet<string>) =>
  <Row extends { item: string; rule: InboxRule; bucket: InboxBucket }>(row: Row): Row[] => {
    if (!done.has(row.item) || STAYS.has(row.rule)) return [row]
    return QUIET.has(row.rule) ? [{ ...row, bucket: 'new' }] : []
  }
