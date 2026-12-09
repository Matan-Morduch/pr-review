import { useSyncExternalStore } from 'react'
import { fetchWaits } from '../api'
import type { Wait } from './waits'

const POLL_MS = 60_000
let waits: Wait[] = []
let timer: number | null = null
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
  if (timer === null) {
    void load()
    timer = window.setInterval(() => void load(), POLL_MS)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && timer !== null) {
      window.clearInterval(timer)
      timer = null
    }
  }
}

export const useWaits = (): Wait[] => useSyncExternalStore(subscribe, () => waits)
