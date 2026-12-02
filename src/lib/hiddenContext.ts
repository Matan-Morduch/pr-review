const STORAGE_KEY = 'pr-review.hidden-context'
const MAX_FILES = 300

type Stored = Record<string, string[]>

const read = (): Stored => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')
    return typeof stored === 'object' && stored !== null ? (stored as Stored) : {}
  } catch {
    return {}
  }
}

const fileId = (path: string) => `${new URLSearchParams(window.location.search).get('pr') ?? ''}|${path}`

export const hiddenContextOf = (path: string): ReadonlySet<string> => {
  const keys = read()[fileId(path)]
  return new Set(Array.isArray(keys) ? keys : [])
}

export const rememberHiddenContext = (path: string, keys: ReadonlySet<string>) => {
  const { [fileId(path)]: _previous, ...others } = read()
  const kept = Object.entries(others).slice(-(MAX_FILES - 1))
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(keys.size > 0 ? [...kept, [fileId(path), [...keys]]] : kept)))
  } catch {
    return
  }
}
