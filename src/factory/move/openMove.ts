import { subscribeToPages } from '../../lib/pageHistory'
import { call } from '../shell/api'

// What is being moved is in the address, so a reload keeps the sheet open: machine:<id>, pr:<owner/repo#n> or item:<item id>.
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((listener) => listener())

const put = (of: string | null) => {
  const params = new URLSearchParams(window.location.search)
  if (of === null) params.delete('move')
  else params.set('move', of)
  window.history.replaceState(window.history.state, '', params.size > 0 ? `?${params}` : window.location.pathname)
  tell()
}

export const openMove = (of: string) => put(of)
export const closeMove = () => put(null)
export const askedMove = (): string | null => new URLSearchParams(window.location.search).get('move')
export const subscribeToMove = (listener: () => void) => {
  listeners.add(listener)
  const leave = subscribeToPages(listener)
  return () => {
    listeners.delete(listener)
    leave()
  }
}

// Makes sure that the worktree of a run that was cut off is there. It says what it had to bring back.
export const resumeRun = (pr: string) => call<{ text: string | null }>(`/claude/resume?ref=${encodeURIComponent(pr)}`, {})
