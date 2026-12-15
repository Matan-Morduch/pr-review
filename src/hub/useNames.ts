import { useEffect, useSyncExternalStore } from 'react'
import { fetchNames, saveNames } from '../api'
import { type Names, nameFor, renamed } from './names'

const COPY_KEY = 'pr-review.names'

const readCopy = (): Names => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(COPY_KEY) ?? '{}')
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Names) : {}
  } catch {
    return {}
  }
}

let names: Names = readCopy()
let started = false
const listeners = new Set<() => void>()

const publish = (next: Names) => {
  names = next
  window.localStorage.setItem(COPY_KEY, JSON.stringify(next))
  listeners.forEach((listener) => listener())
}

// Another device may have named something since, so a rename starts from the stored names.
export const renameTicket = async (ticket: string, name: string, title: string) => {
  const stored = (await fetchNames()).items
  publish((await saveNames(renamed(stored, ticket, name, title))).items)
}

export const useNames = () => {
  const now = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => names,
  )
  useEffect(() => {
    if (started) return
    started = true
    void fetchNames().then((answer) => publish(answer.items), () => undefined)
  }, [])
  return { names: now, nameOf: (ticket: string | null, title: string) => nameFor(now, ticket, title) }
}
