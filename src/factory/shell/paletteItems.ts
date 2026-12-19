import { isItemDone } from '../itemDone'
import { WITH_QA_STATE } from '../../hub/automation'
import type { PrStatus } from '../../hub/hub'
import type { WorkItemView } from '../itemTypes'
import type { PaletteEntry, PaletteGroup } from './palette'
import { itemLink } from './routes'

// A request has no ticket of its own; its ticketState is its project's.
const groupOfItem = (item: WorkItemView): PaletteGroup => (isItemDone(item) ? 'closed' : item.ticket && item.ticketState && WITH_QA_STATE(item.ticketState) ? 'qa' : 'open')

export const groupOfPr = (status: PrStatus): PaletteGroup => (status === 'merged' || status === 'closed' ? 'closed' : 'open')

const KIND = { feature: 'Feature', bug: 'Bug', task: 'Task', idea: 'Idea' } as const

// Ideas, tasks, requests and bugs, so ⌘K opens any item and not only projects and PRs.
export const itemEntries = (items: readonly WorkItemView[], known: ReadonlySet<string>, places: { nameOf: (id: string) => string }): PaletteEntry[] =>
  items.flatMap((item) => {
    const href = itemLink(item.id)
    if (known.has(href)) return []
    const kind = item.id.startsWith('task:imp:') ? 'Request' : KIND[item.kind]
    const project = item.project ? places.nameOf(item.project) || item.project : ''
    const archived = item.group === 'archived'
    return [
      {
        id: `item-${item.id}`,
        title: item.title,
        kind,
        detail: [archived ? 'Archived' : item.next.text, project && project !== item.title ? `in ${project}` : ''].filter(Boolean).join(' · '),
        tone: archived ? undefined : item.next.tone,
        words: [kind, item.ticket, item.project, project, item.source].filter(Boolean).join(' '),
        href,
        ...(item.ticket ? { ticket: item.ticket } : {}),
        rank: archived ? 4 : 2,
        group: groupOfItem(item),
      },
    ]
  })
