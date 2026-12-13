const KEY = 'pr-review.seen-runs'
const KEPT = 100

export const readSeenRuns = (): string[] => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

// A failed run whose log you opened is no longer the state of the PR.
export const rememberSeenRun = (id: string): string[] => {
  const next = [...readSeenRuns().filter((known) => known !== id).slice(1 - KEPT), id]
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    return next
  }
  return next
}
