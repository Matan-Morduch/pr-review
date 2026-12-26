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
