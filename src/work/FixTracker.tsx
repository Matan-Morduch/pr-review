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
      <ol className="wk-fix-steps">
        {progress.steps.map((step) => (
          <li key={step.id} className={`wk-fix-step wk-fix-${step.status}`}>
            <span className="wk-fix-label">{step.label}</span>
            {step.status !== 'todo' && <span className="wk-fix-note">{step.note}</span>}
          </li>
        ))}
      </ol>
      <p className="wk-fix-current">{progress.now}</p>
      {progress.cases.length > 0 && (
        <ul className="wk-fix-cases">
          {progress.cases.map((entry) => (
            <li key={entry.title} className={entry.passed ? 'wk-fix-case-pass' : 'wk-fix-case-fail'}>
              <span className="wk-fix-case-mark" aria-label={entry.passed ? 'passed' : 'failed'}>
                {entry.passed ? '✓' : '✗'}
              </span>
              <span>
                <span className="wk-fix-case-title">{entry.title}</span>
                {entry.note && <span className="wk-fix-case-note">{entry.note}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {progress.next && (
        <p className="wk-fix-next">
          <span className="wk-fix-next-label">Next</span>
          {progress.next}
        </p>
      )}
      {progress.canWatch && (
        <button className="btn btn-primary" disabled={watching} onClick={watch} title={`Turns on automatic for ${progress.ticket}: the app checks when the fix is on demo, dev tests it there, then moves the ticket to Ready for QA when it passes`}>
          {watching ? 'Turning on…' : 'Watch it to demo and dev test'}
        </button>
      )}
      {progress.report && (
        <details className="wk-fix-report">
          <summary>Full dev test report</summary>
          <p>{progress.report}</p>
        </details>
      )}
    </div>
  )
}
