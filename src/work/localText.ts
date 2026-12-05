export const WORK_DRAFTS = 'pr-review.work-drafts'
export const WORK_ANSWERS = 'pr-review.work-answers'
export const NEW_WORK = 'pr-review.new-work'

type Store = Pick<Storage, 'getItem' | 'setItem'>

const readAll = (storage: Store, key: string): Record<string, string> => {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(key) ?? '{}')
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
      : {}
  } catch {
    return {}
  }
}

export const readText = (storage: Store, key: string, id: string): string => readAll(storage, key)[id] ?? ''

export const saveText = (storage: Store, key: string, id: string, text: string) => {
  const all = readAll(storage, key)
  if (text) all[id] = text
  else delete all[id]
  try {
    storage.setItem(key, JSON.stringify(all))
  } catch {
    return
  }
}

export interface NewWorkDraft {
  links: string[]
  notes: string
}

export const readNewWork = (storage: Store, kind: string): NewWorkDraft => {
  try {
    const parsed = JSON.parse(readText(storage, NEW_WORK, kind) || '{}') as Partial<NewWorkDraft>
    return { links: Array.isArray(parsed.links) ? parsed.links.filter((link): link is string => typeof link === 'string') : [], notes: typeof parsed.notes === 'string' ? parsed.notes : '' }
  } catch {
    return { links: [], notes: '' }
  }
}

export const saveNewWork = (storage: Store, kind: string, draft: NewWorkDraft) =>
  saveText(storage, NEW_WORK, kind, draft.links.length === 0 && !draft.notes ? '' : JSON.stringify(draft))
