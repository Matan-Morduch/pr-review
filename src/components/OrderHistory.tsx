import { useState } from 'react'
import { formatDuration, median } from '../lib/duration'
import { timeAgo } from '../lib/time'
import { orderErrorText } from '../factory/prState'
import type { CheckedOrderEntry } from '../review/orderCheck'
import { SentRules } from './SentRules'

interface Props {
  entries: CheckedOrderEntry[]
  pr: string
  activeRunId: string | null
  onStop: () => void
  onClose: (id: string) => void
}

const STALLED_FACTOR = 3
const STALLED_FLOOR_MS = 10 * 60_000

export const OrderHistory = ({ entries, pr, activeRunId, onStop, onClose }: Props) => {
  const [allPrs, setAllPrs] = useState(false)
  const shown = [...entries].filter((entry) => allPrs || entry.pr === pr).reverse()
  const typical = median(shown.flatMap((entry) => (entry.status === 'done' && entry.durationMs ? [entry.durationMs] : [])))
  return (
    <section className="cycle">
      <header className="cycle-head">
        <h2>Ordering history</h2>
        <span className="muted">
          {shown.length} run{shown.length === 1 ? '' : 's'}
          {typical !== null && ` · typical ${formatDuration(typical)}`}
        </span>
        <span className="file-spacer" />
        <label className="muted history-toggle">
          <input type="checkbox" checked={allPrs} onChange={() => setAllPrs((current) => !current)} /> all PRs
        </label>
      </header>
      {shown.length === 0 && <span className="muted">No ordering runs recorded yet.</span>}
      {shown.length > 0 && (
        <table className="fields-table history-table">
          <thead>
            <tr>
              <th>When</th>
              {allPrs && <th>PR</th>}
              <th>Cycle</th>
              <th>Why</th>
              <th>Took</th>
              <th>Input</th>
              <th>Result</th>
              <th>Settings</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((entry) => (
              <tr key={entry.id}>
                <td data-label="When" title={new Date(entry.startedAt).toLocaleString()}>{timeAgo(entry.startedAt)}</td>
                {allPrs && <td data-label="PR">{entry.pr}</td>}
                <td data-label="Cycle">{entry.cycle}</td>
                <td data-label="Why" className="history-reason">{entry.reason}</td>
                <td data-label="Took" className="history-took">{entry.durationMs !== undefined ? formatDuration(entry.durationMs) : '—'}</td>
                <td data-label="Input">
                  {entry.pendingLines} lines / {entry.pendingFiles} files
                </td>
                <td data-label="Result">
                  {entry.status === 'done' && (
                    <>
                      {entry.sections} step{entry.sections === 1 ? '' : 's'}
                      {entry.unsortedLines ? `, ${entry.unsortedLines} unsorted lines` : ''}
                      {entry.toolCalls !== undefined && <span className="muted"> · {entry.toolCalls} tool call{entry.toolCalls === 1 ? '' : 's'}</span>}
                      {entry.mode === 'place' && <span className="muted"> · placed new lines only</span>}
                      {entry.stepsBefore !== undefined && <span className="muted"> · was {entry.stepsBefore} steps before the repair</span>}
                      {entry.kept === 'first' && <span className="muted"> · not used: first order kept</span>}
                      {entry.placedByApp !== undefined && <span className="muted"> · {entry.placedByApp} unsorted line{entry.placedByApp === 1 ? '' : 's'} placed by the app</span>}
                      {entry.findings !== undefined && (
                        <span className={entry.findings.length > 0 ? 'history-stalled' : 'muted'} title={entry.findings.join('\n')}>
                          {' '}
                          · check: {entry.findings.length === 0 ? 'clean' : `${entry.findings.length} finding${entry.findings.length === 1 ? '' : 's'}${entry.mode === 'repair' ? ' left after repair' : entry.mode === 'place' ? '' : ', repair asked'}`}
                        </span>
                      )}
                    </>
                  )}
                  {entry.status === 'error' && <span className="del">failed: {orderErrorText(entry.error ?? 'it gave no reason')}</span>}
                  {entry.status === 'running' && entry.id !== activeRunId && (
                    <span className="history-stalled">
                      no end recorded{' '}
                      <button className="link-button" onClick={() => onClose(entry.id)} title="This run is not going any more. Write its end so the history is right.">
                        Mark stopped
                      </button>
                    </span>
                  )}
                  {entry.status === 'running' &&
                    entry.id === activeRunId &&
                    (Date.now() - Date.parse(entry.startedAt) > Math.max(STALLED_FLOOR_MS, STALLED_FACTOR * (typical ?? 0)) ? (
                      <span className="history-stalled">
                        stalled? running for {formatDuration(Date.now() - Date.parse(entry.startedAt))}{' '}
                        <button className="link-button" onClick={onStop}>
                          Stop
                        </button>
                      </span>
                    ) : (
                      <span className="muted">running…</span>
                    ))}
                </td>
                <td data-label="Settings">
                  {entry.typesFirst ? 'types first' : '—'}
                  {entry.rules && <SentRules id={entry.rules} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
