import type { TicketDraft } from './work'

export const TICKET_EDITS = 'pr-review.ticket-edits'

type Store = Pick<Storage, 'getItem' | 'setItem'>

interface StoredEdit extends TicketDraft {
  base: string
}

const baseOf = (draft: TicketDraft): string => `${draft.title}\n${draft.description}`

const isStoredEdit = (value: unknown): value is StoredEdit => {
  if (typeof value !== 'object' || value === null) return false
  const edit = value as Record<string, unknown>
  return typeof edit.title === 'string' && typeof edit.description === 'string' && typeof edit.base === 'string'
}

const readAll = (storage: Store): Record<string, StoredEdit> => {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(TICKET_EDITS) ?? '{}')
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, StoredEdit] => isStoredEdit(entry[1])))
  } catch {
    return {}
  }
}

export const readTicketEdit = (storage: Store, id: string, draft: TicketDraft): TicketDraft | null => {
  const edit = readAll(storage)[id]
  if (!edit || edit.base !== baseOf(draft)) return null
  return { title: edit.title, description: edit.description }
}

export const saveTicketEdit = (storage: Store, id: string, draft: TicketDraft, edit: TicketDraft | null) => {
  const all = readAll(storage)
  if (edit === null || (edit.title === draft.title && edit.description === draft.description)) delete all[id]
  else all[id] = { title: edit.title, description: edit.description, base: baseOf(draft) }
  try {
    storage.setItem(TICKET_EDITS, JSON.stringify(all))
  } catch {
    return
  }
}
