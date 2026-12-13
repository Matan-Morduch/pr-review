import { useEffect, useState } from 'react'
import { showToast } from '../ui/kit'

export const useNow = (everyMs = 5000): number => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => document.visibilityState === 'visible' && setNow(Date.now()), everyMs)
    return () => window.clearInterval(timer)
  }, [everyMs])
  return now
}

// For what changes with time alone: a tick tells nobody that it happened.
export const useAskAgain = (reload: () => unknown, everyMs: number) =>
  useEffect(() => {
    const timer = window.setInterval(() => document.visibilityState === 'visible' && void reload(), everyMs)
    return () => window.clearInterval(timer)
  }, [reload, everyMs])

// The button waits for this promise; a refusal of the server is said in a toast instead of getting lost.
export const tried = async (work: () => Promise<unknown>, said?: string): Promise<boolean> => {
  try {
    await work()
    if (said) showToast(said)
    return true
  } catch (failure) {
    showToast(failure instanceof Error ? failure.message : String(failure))
    return false
  }
}

export const Trouble = ({ error }: { error: string | null }) =>
  error ? (
    <div className="sf-card act-trouble" role="alert">
      ■ {error}
    </div>
  ) : null

export const searchWith = (changes: Record<string, string | null>): string => {
  const params = new URLSearchParams(window.location.search)
  for (const [name, value] of Object.entries(changes)) value === null || value === '' ? params.delete(name) : params.set(name, value)
  return `?${params}`
}
