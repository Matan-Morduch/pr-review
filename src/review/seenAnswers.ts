import { useSyncExternalStore } from 'react'
import type { SeenAnswers } from './answerMarks'

// Which answers you have seen: per thread, the time of the last answer you saw. Kept on this device.
const KEY = 'pr-review.answers-seen'
const MAX = 500
const listeners = new Set<() => void>()
let current: SeenAnswers = read()

function read(): SeenAnswers {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? (parsed as SeenAnswers) : {}
  } catch {
    return {}
  }
}

export const markAnswerSeen = (key: string, at: string) => {
  if ((current[key] ?? '') >= at) return
  const kept = Object.entries({ ...current, [key]: at }).sort(([, one], [, other]) => other.localeCompare(one)).slice(0, MAX)
  current = Object.fromEntries(kept)
  window.localStorage.setItem(KEY, JSON.stringify(current))
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useSeenAnswers = (): SeenAnswers => useSyncExternalStore(subscribe, () => current)
