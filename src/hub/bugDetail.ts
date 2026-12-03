import { useEffect, useState } from 'react'
import { fetchBugDetail } from '../api'
import type { BugDetail } from './hub'

const STORE_KEY = 'pr-review.bug-details'
const KEEP = 40

type Kept = Record<string, { at: number; bug: BugDetail }>

export const withKept = (kept: Kept, bug: BugDetail, now: number, keep: number = KEEP): Kept =>
  Object.fromEntries(
    Object.entries({ ...kept, [bug.id]: { at: now, bug } })
      .sort((left, right) => right[1].at - left[1].at)
      .slice(0, keep),
  )

export const sameDetail = (left: BugDetail, right: BugDetail): boolean => JSON.stringify(left) === JSON.stringify(right)

const readKept = (): Kept => {
  try {
    return (JSON.parse(window.localStorage.getItem(STORE_KEY) ?? '{}') as Kept) ?? {}
  } catch {
    return {}
  }
}

const remember = (bug: BugDetail) => {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(withKept(readKept(), bug, Date.now())))
  } catch {
    return
  }
}

const loading = new Map<string, Promise<BugDetail | null>>()

const load = (id: string): Promise<BugDetail | null> => {
  const running = loading.get(id)
  if (running) return running
  const started = fetchBugDetail(id)
    .then((answer) => {
      if (answer.bug) remember(answer.bug)
      return answer.bug
    })
    .finally(() => loading.delete(id))
  loading.set(id, started)
  return started
}

export const prefetchBug = (id: string) => {
  if (!readKept()[id]) void load(id).catch(() => undefined)
}

export type BugLoad = { state: 'loading' } | { state: 'failed'; reason: string } | { state: 'ready'; bug: BugDetail | null; refreshing: boolean }

export const useBugDetail = (id: string): BugLoad => {
  const [loaded, setLoaded] = useState<BugLoad>(() => {
    const kept = readKept()[id]
    return kept ? { state: 'ready', bug: kept.bug, refreshing: true } : { state: 'loading' }
  })
  useEffect(() => {
    let current = true
    const kept = readKept()[id]
    setLoaded(kept ? { state: 'ready', bug: kept.bug, refreshing: true } : { state: 'loading' })
    load(id)
      .then((bug) => current && setLoaded((before) => (before.state === 'ready' && before.bug && bug && sameDetail(before.bug, bug) ? { ...before, refreshing: false } : { state: 'ready', bug, refreshing: false })))
      .catch((failure: unknown) => current && setLoaded((before) => (before.state === 'ready' ? { ...before, refreshing: false } : { state: 'failed', reason: failure instanceof Error ? failure.message : String(failure) })))
    return () => {
      current = false
    }
  }, [id])
  return loaded
}
