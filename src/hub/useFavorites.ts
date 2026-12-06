import { useEffect, useSyncExternalStore } from 'react'
import { fetchFavorites, saveFavorites } from '../api'
import { type Favorite, favoriteKey, toggleFavorite } from './favorites'

let items: readonly Favorite[] = []
let started = false
const listeners = new Set<() => void>()

const publish = (next: readonly Favorite[]) => {
  items = next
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
    has: (favorite: Favorite) => list.some((item) => favoriteKey(item) === favoriteKey(favorite)),
    toggle: (favorite: Favorite) => save(toggleFavorite(list, favorite)),
    order: (keys: string[]) => save(keys.map((key) => list.find((item) => favoriteKey(item) === key)).filter((item): item is Favorite => item !== undefined)),
  }
}
