import { useSyncExternalStore } from 'react'
import { isOpen, readView, type SideView } from './sideProjects'

const KEY = 'pr-review.side-projects'
const PINNED_KEY = 'pr-review.pinned-open'
const QUERY_KEY = 'pr-review.side-filter'

let view: SideView = readView(window.localStorage.getItem(KEY), window.localStorage.getItem(PINNED_KEY))
let query = window.sessionStorage.getItem(QUERY_KEY) ?? ''
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const tell = () => listeners.forEach((listener) => listener())
const save = (next: SideView) => {
  view = next
  window.localStorage.setItem(KEY, JSON.stringify(next))
  tell()
}

// One view for the sidebar and for the drawer on a pull request.
export const useSideView = () => ({ view: useSyncExternalStore(subscribe, () => view), query: useSyncExternalStore(subscribe, () => query) })

export const toggleOpen = (key: string, viewing: string | null) => save({ ...view, open: { ...view.open, [key]: !isOpen(view, key, viewing) } })
export const toggleMerged = (key: string) => save({ ...view, unfolded: view.unfolded.includes(key) ? view.unfolded.filter((entry) => entry !== key) : [...view.unfolded, key] })
export const toggleAll = () => save({ ...view, all: !view.all })
export const setQuery = (next: string) => {
  query = next
  window.sessionStorage.setItem(QUERY_KEY, next)
  tell()
}
