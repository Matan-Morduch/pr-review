import { useEffect, useSyncExternalStore } from 'react'
import { fetchFavorites, saveFavorites } from '../api'
import { type Favorite, favoriteKey, toggleFavorite } from './favorites'

const COPY_KEY = 'pr-review.favorites'

// The last answer of the server, so what is pinned does not jump to the top a moment after the page opens.
const readCopy = (): readonly Favorite[] => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(COPY_KEY) ?? '[]')
    return Array.isArray(stored) ? (stored as Favorite[]) : []
  } catch {
    return []
  }
}

let items: readonly Favorite[] = readCopy()
let started = false
let loaded = false
const listeners = new Set<() => void>()

const publish = (next: readonly Favorite[]) => {
  loaded = true
  items = next
  window.localStorage.setItem(COPY_KEY, JSON.stringify(next))
  listeners.forEach((listener) => listener())
}

const save = (next: Favorite[]) => {
  publish(next)
  void saveFavorites(next).then((answer) => publish(answer.items), () => undefined)
}

let reading: Promise<void> | null = null
const load = () => (reading ??= fetchFavorites().then((answer) => publish(answer.items)).finally(() => (reading = null)))

// The copy on this device can be older than what another one saved, so a change waits for the stored list. Without it nothing is saved.
const change = (apply: (stored: readonly Favorite[]) => Favorite[]): void | Promise<void> => (loaded ? save(apply(items)) : load().then(() => save(apply(items)), () => undefined))

const holds = (list: readonly Favorite[], favorite: Favorite) => list.some((item) => favoriteKey(item) === favoriteKey(favorite))

export const toggleStored = (favorite: Favorite) => {
  const wasOn = holds(items, favorite)
  return change((stored) => (holds(stored, favorite) === wasOn ? toggleFavorite(stored, favorite) : [...stored]))
}
// A pin that this device did not show yet stays, after the ones you ordered.
const orderStored = (keys: string[]) => change((stored) => [...keys.flatMap((key) => stored.find((item) => favoriteKey(item) === key) ?? []), ...stored.filter((item) => !keys.includes(favoriteKey(item)))])

export const useFavorites = () => {
  const list = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => items,
  )
  useEffect(() => {
    if (started) return
    started = true
    void load().catch(() => undefined)
  }, [])
  return {
    items: list,
    // Before the stored list is here, a pin would be saved as the only one.
    loaded,
    has: (favorite: Favorite) => holds(list, favorite),
    toggle: (favorite: Favorite) => void toggleStored(favorite),
    order: (keys: string[]) => void orderStored(keys),
  }
}
