import { useEffect, useState, useSyncExternalStore } from 'react'
import { XIcon } from '@primer/octicons-react'
import { fetchRunningBuild } from '../api'
import { offersReload } from '../lib/newVersion'
import './newVersion.css'

const DISMISSED_KEY = 'pr-review.new-version-dismissed'
const CHECK_EVERY_MS = 3 * 60_000
const MINE = String(import.meta.env.VITE_BUILD_ID ?? '')

let unknownAction = false
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const setUnknownAction = (seen: boolean) => {
  unknownAction = seen
  listeners.forEach((listener) => listener())
}

export const reportUnknownAction = () => setUnknownAction(true)

export const NewVersionWatch = () => {
  const [served, setServed] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState(() => window.localStorage.getItem(DISMISSED_KEY))
  const unknown = useSyncExternalStore(subscribe, () => unknownAction)
  useEffect(() => {
    // A failed check keeps what the last answer said: the server is often just restarting.
    const check = () => document.visibilityState === 'visible' && void fetchRunningBuild().then(({ build }) => setServed(build), () => undefined)
    check()
    const timer = window.setInterval(check, CHECK_EVERY_MS)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  if (!offersReload({ mine: MINE, served, dismissed, unknownAction: unknown })) return null
  const dismiss = () => {
    if (served) window.localStorage.setItem(DISMISSED_KEY, served)
    setDismissed(served)
    setUnknownAction(false)
  }
  return (
    <div className="new-version" role="status">
      <span>New version</span>
      <span aria-hidden="true">·</span>
      <button type="button" className="new-version-reload" onClick={() => window.location.reload()}>
        Reload
      </button>
      <button type="button" className="new-version-dismiss" aria-label="Dismiss the new version notice" title="Not now" onClick={dismiss}>
        <XIcon size={12} />
      </button>
    </div>
  )
}
