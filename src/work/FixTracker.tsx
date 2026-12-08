import { useCallback, useEffect, useState } from 'react'
import { fetchFixProgress, fixAgain, type FixProgressView, watchFix } from '../api'
import { ClaudeText } from '../components/Markdown'
import { appLinkOfPr } from '../hub/openPrs'
import { openPage } from '../lib/pageHistory'
import type { DevTestCase, FixTurn } from './fixProgress'
import type { FixResult } from './work'

const POLL_MS = 30_000

const TURN_LABEL: Record<FixTurn, string> = { you: 'Your turn', app: 'Nothing to do now', qa: 'With QA', done: 'Done' }

const VERDICT_LABEL: Record<FixResult['verdict'], string> = { verified: 'checked by Claude', partial: 'partly checked by Claude', failed: 'Claude could not check it' }

const Cases = ({ cases }: { cases: DevTestCase[] }) => (
  <ul className="wk-fix-cases">
    {cases.map((entry) => (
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
)

const Report = ({ text }: { text: string }) =>
  text ? (
    <details className="wk-fix-report">
      <summary>Full dev test report</summary>
      <p>{text}</p>
    </details>
  ) : null

export const FixTracker = ({ id, fix }: { id: string; fix: FixResult }) => {
  const [progress, setProgress] = useState<FixProgressView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'watch' | 'refix' | null>(null)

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

  const act = (kind: 'watch' | 'refix') => {
    setBusy(kind)
    ;(kind === 'watch' ? watchFix(id) : fixAgain(id))
      .then(setProgress)
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setBusy(null))
  }

  if (error) return <p className="muted">Could not tell where the fix is: {error}</p>
  if (!progress) return <p className="muted">Checking where the fix is…</p>

  const pr = progress.pr
  const isFirst = !progress.history
  const summary = isFirst ? fix.summary : progress.prSummary
  const reviewLink = pr?.url ? appLinkOfPr(pr.url) : null
  const prOpen = progress.steps[0]?.status === 'now' && pr !== null
  const history = progress.history

  return (
    <div className="wk-fix-track" aria-label="Where the fix is">
      <div className={`wk-fix-action wk-fix-turn-${progress.turn}`}>
        <span className="wk-fix-turn">{TURN_LABEL[progress.turn]}</span>
        <h3 className="wk-fix-headline">{progress.now}</h3>
        {(prOpen || progress.canRefix || progress.canWatch) && (
          <div className="wk-fix-buttons">
            {prOpen && reviewLink && (
              <a
                className="btn btn-primary"
                href={reviewLink}
                onClick={(event) => {
                  event.preventDefault()
                  openPage(reviewLink)
                }}
              >
                Review #{pr.number}
              </a>
            )}
            {prOpen && pr.url && (
              <a className="btn" href={pr.url} target="_blank" rel="noreferrer">
                Open on GitHub
              </a>
            )}
            {progress.canRefix && (
              <button className="btn btn-primary" disabled={busy !== null} onClick={() => act('refix')} title="Claude gets the dev test report with the failed case, writes a new fix and opens a draft pull request">
                {busy === 'refix' ? 'Starting…' : 'Start a new fix'}
              </button>
            )}
            {progress.canWatch && (
              <button className="btn btn-primary" disabled={busy !== null} onClick={() => act('watch')} title={`Turns on automatic for ${progress.ticket}: the app checks when the fix is on demo, dev tests it there, then moves the ticket to Ready for QA when it passes`}>
                {busy === 'watch' ? 'Turning on…' : 'Watch it to demo and dev test'}
              </button>
            )}
          </div>
        )}
        {progress.next && <p className="wk-fix-then">{progress.next}</p>}
      </div>

      <ol className="wk-fix-steps">
        {progress.steps.map((step) => (
          <li key={step.id} className={`wk-fix-step wk-fix-${step.status}`}>
            <span className="wk-fix-label">{step.label}</span>
            {step.status !== 'todo' && <span className="wk-fix-note">{step.note}</span>}
          </li>
        ))}
      </ol>

      {progress.cases.length > 0 && (
        <>
          <p className="wk-fix-sub">Dev test on demo</p>
          <Cases cases={progress.cases} />
          <Report text={progress.report} />
        </>
      )}

      {summary && (
        <div className="wk-fix-what">
          <p className="wk-fix-sub">
            What #{pr?.number} changes{isFirst ? ` · ${VERDICT_LABEL[fix.verdict]}` : ''}
          </p>
          <ClaudeText text={summary} />
        </div>
      )}

      {history && (
        <details className="wk-fix-history">
          <summary>{progress.earlier}</summary>
          {history.cases.length > 0 && <Cases cases={history.cases} />}
          <Report text={history.report} />
          <p className="wk-fix-sub">What #{history.number} changed · {VERDICT_LABEL[fix.verdict]}</p>
          <ClaudeText text={fix.summary} />
        </details>
      )}
    </div>
  )
}
