import { useCallback, useEffect, useState } from 'react'
import { askBtw, fetchBtw } from '../api'
import { type BtwEntry, type BtwTarget, btwKey } from './btw'
import { useTopic } from './stream/useTopic'

export interface Btw {
  entries: BtwEntry[]
  running: boolean
  error: string | null
  ask: (question: string, over?: { about?: string; prompt?: string }) => Promise<boolean>
}

const POLL_MS = 4000

export const useBtw = (target: BtwTarget | null): Btw => {
  const key = target ? btwKey(target) : null
  const [entries, setEntries] = useState<BtwEntry[]>([])
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    if (!target) return
    try {
      const view = await fetchBtw(target)
      setEntries(view.entries)
      setRunning(view.running)
    } catch {
      return
    }
  }, [key])
  useEffect(() => {
    setEntries([])
    setRunning(false)
    setError(null)
    void load()
  }, [load])
  useTopic(key === null ? null : ['btw'], load, { downMs: running ? POLL_MS : 5 * 60_000, first: false })
  const ask = useCallback(
    async (question: string, over?: { about?: string; prompt?: string }) => {
      if (!target) return false
      try {
        const view = await askBtw(target, question, over)
        setEntries(view.entries)
        setRunning(view.running)
        setError(null)
        return true
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : String(failure))
        return false
      }
    },
    [key],
  )
  return { entries, running, error, ask }
}
