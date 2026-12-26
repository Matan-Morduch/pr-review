export const WORK_ANSWERS = 'pr-review.work-answers'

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
