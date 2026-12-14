import { useSyncExternalStore } from 'react'

const EVENT = 'pr-review:url'

const subscribe = (listener: () => void) => {
  window.addEventListener(EVENT, listener)
  window.addEventListener('popstate', listener)
  return () => {
    window.removeEventListener(EVENT, listener)
    window.removeEventListener('popstate', listener)
  }
}

export const subscribeToUrl = subscribe

const search = () => window.location.search

export const useSearch = (): string => useSyncExternalStore(subscribe, search)

export const useUrlParam = (name: string): string | null => new URLSearchParams(useSearch()).get(name)

export const setUrlParams = (changes: Record<string, string | null>) => {
  const params = new URLSearchParams(window.location.search)
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) params.delete(name)
    else params.set(name, value)
  }
  const next = params.toString()
  window.history.replaceState(window.history.state, '', next === '' ? window.location.pathname : `?${next}`)
  window.dispatchEvent(new Event(EVENT))
}

// An old page asked for on purpose stays an old page.
export const keptOld = () => (new URLSearchParams(window.location.search).get('old') === '1' ? 'old=1&' : '')

export const IN_PAGE_PARAMS = ['bug', 'improvement', 'orchestrator', 'ticket'] as const

export const inPageChange = (from: string, to: string): Record<string, string | null> | null => {
  const before = new URLSearchParams(from)
  const after = new URLSearchParams(to)
  const project = after.get('project')
  if (!project || project !== before.get('project') || before.get('pr') || before.get('work')) return null
  const others = (params: URLSearchParams) =>
    [...params.keys()]
      .filter((name) => !(IN_PAGE_PARAMS as readonly string[]).includes(name))
      .sort()
      .join(',')
  if (others(before) !== others(after)) return null
  return Object.fromEntries(IN_PAGE_PARAMS.map((name) => [name, after.get(name)]))
}
