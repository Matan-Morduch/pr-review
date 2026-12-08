import { useCallback, useEffect, useState } from 'react'
import { fetchFixProgress, type FixProgressView, watchFix } from '../api'

const POLL_MS = 30_000

export const FixTracker = ({ id }: { id: string }) => {
  const [progress, setProgress] = useState<FixProgressView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [watching, setWatching] = useState(false)

  const load = useCallback(() => {
    fetchFixProgress(id)
      .then((next) => {
        setProgress(next)
        setError(null)
      })
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  }, [id])

  useEffect(() => {
    load()
    const timer = window.setInterval(() => document.visibilityState === 'visible' && load(), POLL_MS)
    return () => window.clearInterval(timer)
  }, [load])

  const watch = () => {
    setWatching(true)
    watchFix(id)
      .then(setProgress)
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setWatching(false))
  }

  if (error) return <p className="muted">Could not tell where the fix is: {error}</p>
  if (!progress) return <p className="muted">Checking where the fix is…</p>
  return (
    <div className="wk-fix-track" aria-label="Where the fix is">
      <div className="wk-fix-current">
        <span className="wk-fix-current-label">Now</span>
        <span>{progress.now}</span>
        {progress.canWatch && (
          <button className="btn btn-primary" disabled={watching} onClick={watch} title={`Turns on automatic for ${progress.ticket}: the app checks when the fix is on demo, dev tests it there, then asks you before moving the ticket`}>
            {watching ? 'Turning on…' : 'Watch it to demo and dev test'}
          </button>
        )}
      </div>
      <ol className="wk-fix-steps">
        {progress.steps.map((step) => (
          <li key={step.id} className={`wk-fix-step wk-fix-${step.status}`} title={step.note}>
            <span className="wk-fix-dot" aria-hidden="true" />
            <span className="wk-fix-label">{step.label}</span>
            {step.note && step.status !== 'todo' && <span className="wk-fix-note">{step.note}</span>}
          </li>
        ))}
      </ol>
    </div>
  )
}
