import { useCallback, useEffect, useState } from 'react'
import { call } from '../shell/api'

export interface Check<T> {
  data: T | null
  error: string | null
  isChecking: boolean
  again: () => Promise<void>
}

// One question to a machine: asked when the page opens, and again only on a click, because each answer takes seconds.
export const useCheck = <T>(path: string): Check<T> => {
  const [found, setFound] = useState<Omit<Check<T>, 'again'>>({ data: null, error: null, isChecking: true })
  const ask = useCallback(
    async (fresh: boolean) => {
      setFound((before) => ({ ...before, isChecking: true }))
      try {
        const data = await call<T>(`${path}${fresh ? '?fresh=1' : ''}`)
        setFound({ data, error: null, isChecking: false })
      } catch (failure) {
        setFound({ data: null, error: failure instanceof Error ? failure.message : String(failure), isChecking: false })
      }
    },
    [path],
  )
  useEffect(() => void ask(false), [ask])
  return { ...found, again: useCallback(() => ask(true), [ask]) }
}
