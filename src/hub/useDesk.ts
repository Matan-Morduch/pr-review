import { useSyncExternalStore } from 'react'
import { fetchDesk, markDeskItem } from '../api'
import { awake, type DeskItem, inAreaOrder } from './desk'

interface DeskState {
  items: DeskItem[] | null
  error: string | null
}

let state: DeskState = { items: null, error: null }
const listeners = new Set<() => void>()
const set = (next: DeskState) => {
  state = next
  listeners.forEach((listener) => listener())
}

const POLL_MS = 8000
let timer: number | null = null
let loading: Promise<void> | null = null

export const refreshDesk = (): Promise<void> => {
  loading ??= fetchDesk()
    .then((answer) => set({ items: answer.items, error: null }))
    .catch((failure: unknown) =>
      set({
        ...state,
        error: failure instanceof Error ? failure.message : String(failure),
      }),
    )
    .finally(() => {
      loading = null
    })
  return loading
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  if (listeners.size === 1) {
    void refreshDesk()
    timer = window.setInterval(() => document.visibilityState === 'visible' && void refreshDesk(), POLL_MS)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && timer !== null) {
      window.clearInterval(timer)
      timer = null
    }
  }
}

const current = () => state

export const useDesk = (): DeskState => useSyncExternalStore(subscribe, current)

const AWAKE_KEY = 'pr-review.desk-awake-only'
let awakeOnly = window.localStorage.getItem(AWAKE_KEY) === '1'
const awakeListeners = new Set<() => void>()

export const setAwakeOnly = (next: boolean) => {
  awakeOnly = next
  window.localStorage.setItem(AWAKE_KEY, next ? '1' : '0')
  awakeListeners.forEach((listener) => listener())
}

export const useAwakeOnly = (): boolean =>
  useSyncExternalStore(
    (listener) => {
      awakeListeners.add(listener)
      return () => awakeListeners.delete(listener)
    },
    () => awakeOnly,
  )

export const shownOnDesk = (items: DeskItem[], onlyAwake: boolean): DeskItem[] => (onlyAwake ? awake(items) : items)

export const deskItems = (): DeskItem[] => inAreaOrder(shownOnDesk(state.items ?? [], awakeOnly))

export const markDesk = (mark: Parameters<typeof markDeskItem>[0]): Promise<void> =>
  markDeskItem(mark)
    .then((answer) => set({ items: answer.items, error: null }))
    .catch((failure: unknown) =>
      set({
        ...state,
        error: failure instanceof Error ? failure.message : String(failure),
      }),
    )
