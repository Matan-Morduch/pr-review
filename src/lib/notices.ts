import { useSyncExternalStore } from 'react'

export interface NoticeAction {
  label: string
  run: () => void
  disabled?: boolean
}

export interface Notice {
  id: string
  level: 'error' | 'warning' | 'info'
  title: string
  text?: string
  detail?: string
  since: string
  actions?: NoticeAction[]
}

let notices: readonly Notice[] = []
const listeners = new Set<() => void>()

const publish = (next: readonly Notice[]) => {
  notices = next
  listeners.forEach((listener) => listener())
}

export const setNotice = (notice: Omit<Notice, 'since'>) => {
  const known = notices.find((entry) => entry.id === notice.id)
  const entry: Notice = { ...notice, since: known?.since ?? new Date().toISOString() }
  publish(known ? notices.map((other) => (other === known ? entry : other)) : [...notices, entry])
}

export const clearNotice = (id: string) => {
  if (notices.some((entry) => entry.id === id)) publish(notices.filter((entry) => entry.id !== id))
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useNotices = () => useSyncExternalStore(subscribe, () => notices)
