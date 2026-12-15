const KEY = 'pr-review.item-looked'

const readAll = (storage: Storage): Record<string, string> => {
  try {
    const stored: unknown = JSON.parse(storage.getItem(KEY) ?? '{}')
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, string>) : {}
  } catch {
    return {}
  }
}

export const readLooked = (storage: Storage, item: string): string | null => {
  const at = readAll(storage)[item]
  return typeof at === 'string' ? at : null
}

export const saveLooked = (storage: Storage, item: string, at: string): void => {
  try {
    storage.setItem(KEY, JSON.stringify({ ...readAll(storage), [item]: at }))
  } catch {
    return
  }
}
