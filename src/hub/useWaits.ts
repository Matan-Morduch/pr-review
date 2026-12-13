import { useSyncExternalStore } from 'react'
import { fetchWaits } from '../api'
import { watchTopics } from '../lib/stream/useTopic'
import type { Wait } from './waits'

const POLL_MS = 60_000
let waits: Wait[] = []
let unwatch: (() => void) | null = null
const listeners = new Set<() => void>()

const load = () =>
  fetchWaits()
    .then((view) => {
      waits = view.waits
      listeners.forEach((listener) => listener())
    })
    .catch(() => undefined)

export const setWaits = (next: Wait[]) => {
  waits = next
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  unwatch ??= watchTopics(['waits'], load, { downMs: POLL_MS })
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    unwatch?.()
    unwatch = null
  }
}

export const useWaits = (): Wait[] => useSyncExternalStore(subscribe, () => waits)
