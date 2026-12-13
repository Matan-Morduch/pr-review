import { useCallback, useEffect, useState } from 'react'
import { fetchFixProgress, fixAgain, type FixProgressView, watchFix } from '../api'
import { ActionButton } from '../components/ActionButton'
import { ClaudeText } from '../components/Markdown'
import { appLinkOfPr } from '../hub/openPrs'
import { openPage } from '../lib/pageHistory'
import type { DevTestCase, FixPrRow, FixTurn } from './fixProgress'
import type { FixResult } from './work'

const POLL_MS = 15_000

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

const statusOf = (row: FixPrRow) => (row.replacedBy !== null ? `did not fix it on demo · replaced by #${row.replacedBy}` : (row.progress.steps.find((step) => step.status === 'now' || step.status === 'problem')?.note ?? row.progress.now))

const toneOf = (row: FixPrRow) => (row.replacedBy !== null || row.progress.steps.some((step) => step.status === 'problem') ? 'problem' : row.progress.turn === 'qa' || row.progress.turn === 'done' ? 'done' : 'now')

interface RowActions {
  busy: 'watch' | 'refix' | null
  act: (kind: 'watch' | 'refix') => unknown
  ticket: string
}

const RowAction = ({ row, actions }: { row: FixPrRow; actions: RowActions }) => {
  const progress = row.progress
  if (row.replacedBy !== null) return null
  const reviewLink = appLinkOfPr(row.url)
  const prOpen = progress.steps[0]?.status !== 'done'
  const yours = progress.turn === 'you'
  return (
    <div className={`wk-fix-row-action wk-fix-turn-${progress.turn}`}>
      <span className="wk-fix-turn">{TURN_LABEL[progress.turn]}</span>
      <span className="wk-fix-row-headline">{progress.now}</span>
      {prOpen && reviewLink && (
        <a
          className={yours ? 'btn btn-small btn-primary' : 'btn btn-small'}
          href={reviewLink}
          onClick={(event) => {
            event.preventDefault()
            openPage(reviewLink)
          }}
        >
          {yours ? 'Review' : 'Open'}
        </a>
      )}
      {prOpen && (
        <a className="btn btn-small" href={row.url} target="_blank" rel="noreferrer">
          GitHub
        </a>
      )}
      {progress.canRefix && (
        <ActionButton className="btn btn-small btn-primary" disabled={actions.busy !== null} onClick={() => actions.act('refix')} title="Claude gets the dev test report with the failed case, writes a new fix and opens a draft pull request">
          {actions.busy === 'refix' ? 'Starting…' : 'Start a new fix'}
        </ActionButton>
      )}
      {progress.canWatch && (
        <ActionButton className="btn btn-small btn-primary" disabled={actions.busy !== null} onClick={() => actions.act('watch')} title={`Turns on automatic for ${actions.ticket}: the app checks when the fix is on demo, dev tests it there, then ${progress.escalation ? 'comments on the ticket (a CS escalation stays In Progress)' : `moves the ticket to ${progress.moveTo} when it passes`}`}>
          {actions.busy === 'watch' ? 'Turning on…' : 'Watch it to demo'}
        </ActionButton>
      )}
      {progress.next && <p className="wk-fix-then">{progress.next}</p>}
    </div>
  )
}

const PrRow = ({ row, open, verdict, actions }: { row: FixPrRow; open: boolean; verdict: string; actions: RowActions }) => (
  <details className="wk-fix-pr" open={open}>
    <summary>
      <a href={row.url} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>
        #{row.number}
      </a>
      <span className="wk-fix-pr-title">{row.title}</span>
      <span className={`wk-fix-pr-status wk-fix-tone-${toneOf(row)}`}>{statusOf(row)}</span>
    </summary>
    <RowAction row={row} actions={actions} />
    <ol className="wk-fix-steps">
      {row.progress.steps.map((step) => (
        <li key={step.id} className={`wk-fix-step wk-fix-${step.status}`}>
          <span className="wk-fix-label">{step.label}</span>
          {step.status !== 'todo' && <span className="wk-fix-note">{step.note}</span>}
        </li>
      ))}
    </ol>
    {row.progress.cases.length > 0 && (
      <>
        <p className="wk-fix-sub">Dev test on demo</p>
        <Cases cases={row.progress.cases} />
      </>
    )}
    {row.progress.report && (
      <details className="wk-fix-report">
        <summary>Full dev test report</summary>
        <p>{row.progress.report}</p>
      </details>
    )}
    {row.summary && (
      <>
        <p className="wk-fix-sub">What it changes{verdict ? ` · ${verdict}` : ''}</p>
        <ClaudeText text={row.summary} />
      </>
    )}
  </details>
)

const askedText = (text: string) => text.split('\n\n').slice(1).join('\n\n').trim()

export const FixTracker = ({ id, fix, instructions }: { id: string; fix: FixResult; instructions?: string[] }) => {
  const [view, setView] = useState<FixProgressView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'watch' | 'refix' | null>(null)

  const load = useCallback(() => {
    fetchFixProgress(id)
      .then((next) => {
        setView(next)
        setError(null)
      })
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  }, [id])

  useEffect(() => {
    load()
    const timer = window.setInterval(() => document.visibilityState === 'visible' && load(), POLL_MS)
    const onFocus = () => load()
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [load])

  const act = (kind: 'watch' | 'refix') => {
    setBusy(kind)
    return (kind === 'watch' ? watchFix(id) : fixAgain(id))
      .then(setView)
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setBusy(null))
  }

  if (error) return <p className="muted">Could not tell where the fix is: {error}</p>
  if (!view) return <p className="muted">Checking where the fix is…</p>
  const main = view.main
  if (!main) return <p className="muted">No pull request for this fix yet.</p>

  const asked = (instructions ?? []).map(askedText).filter(Boolean)
  const several = view.rows.length > 1
  const actions: RowActions = { busy, act, ticket: view.ticket }

  return (
    <div className="wk-fix-track" aria-label="Where the fix is">
      {asked.length > 0 && (
        <div className="wk-fix-asked">
          <p className="wk-fix-sub">What you asked for</p>
          {asked.map((text, index) => (
            <div key={index} className="wk-pre">
              {text}
            </div>
          ))}
        </div>
      )}
      {several && fix.summary && (
        <div className="wk-fix-what">
          <p className="wk-fix-sub">What the fix changes · {VERDICT_LABEL[fix.verdict]}</p>
          <ClaudeText text={fix.summary} />
        </div>
      )}
      <p className="wk-fix-sub">
        {several ? `Pull requests (${view.rows.length})` : 'Pull request'} <span className="wk-fix-fresh">updates by itself</span>
      </p>
      {view.rows.map((row) => (
        <PrRow
          key={row.number}
          row={several && row.summary === fix.summary ? { ...row, summary: '' } : row}
          open={row.replacedBy === null || row.number === main.number}
          verdict={!several && row.summary === fix.summary ? VERDICT_LABEL[fix.verdict] : ''}
          actions={actions}
        />
      ))}
    </div>
  )
}
