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
    void fetchFavorites().then((answer) => publish(answer.items), () => undefined)
  }, [])
  return {
    items: list,
    // Before the stored list is here, a pin would be saved as the only one.
    loaded,
    has: (favorite: Favorite) => list.some((item) => favoriteKey(item) === favoriteKey(favorite)),
    toggle: (favorite: Favorite) => save(toggleFavorite(list, favorite)),
    order: (keys: string[]) => save(keys.map((key) => list.find((item) => favoriteKey(item) === key)).filter((item): item is Favorite => item !== undefined)),
  }
}
