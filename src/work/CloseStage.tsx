import { CheckCircleFillIcon, DotFillIcon } from '@primer/octicons-react'
import { useCallback, useEffect, useState } from 'react'
import { fetchClosing, resolveWork, updateWork } from '../api'
import { ActionButton } from '../components/ActionButton'
import { timeAgo } from '../lib/time'
import type { ClosingView } from './closing'
import { NeedsYou } from './NeedsYou'
import type { StepName } from './work'

export const CloseStage = ({ id, running, replyDraft, onChanged, step }: { id: string; running: boolean; replyDraft: string; onChanged: () => void; step: (body: { step: StepName } & Record<string, unknown>) => unknown }) => {
  const [view, setView] = useState<ClosingView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sure, setSure] = useState(false)
  const load = useCallback(() => {
    fetchClosing(id)
      .then(setView)
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  }, [id])
  useEffect(load, [load, running])
  if (!view) return error ? <div className="action-last-problem">{error}</div> : <div className="muted">Checking what is left before this is done…</div>
  if (view.resolvedAt)
    return (
      <section className="wk-group" aria-label="Closed">
        <div className="wk-box">
          <CheckCircleFillIcon size={14} className="hub-text-approved" /> Closed as fixed {timeAgo(view.resolvedAt)} · {view.ticket} is {view.ticketState?.name ?? 'closed'}
        </div>
      </section>
    )
  const tick = (itemId: string, on: boolean) =>
    updateWork(id, { closeTick: { id: itemId, on } })
      .then(() => load())
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  const open = view.items.filter((item) => item.blocking && item.state !== 'done').length
  const target = view.ticketState && /qa|done|cancel/i.test(view.ticketState.name) ? `${view.ticket} stays ${view.ticketState.name}` : `${view.ticket} moves to Done`
  return (
    <NeedsYou
      title={view.ticketDone && !view.ready ? `${view.ticket} is Done: close the investigation?` : view.ready ? 'Ready to close as fixed' : 'Before this is done'}
      label={view.ready || view.ticketDone ? 'Claude needs you' : `${open} left`}
      note={view.ticketDone && !view.ready ? 'The ticket is already Done in Linear. Check what is still open below before you close.' : 'The app checks these by itself; the ones marked for you need your tick.'}
    >
      <ul className="close-list">
        {view.items.map((item) => (
          <li key={item.id} className={`close-item close-${item.state}`}>
            {item.state === 'done' ? <CheckCircleFillIcon size={14} className="close-mark" /> : <DotFillIcon size={14} className="close-mark" />}
            <span className="close-text">
              <b>{item.label}</b>
              <span className="muted"> {item.note}</span>
            </span>
            {item.tick && (
              <label className="close-tick">
                <input type="checkbox" checked={item.state === 'done'} onChange={(event) => void tick(item.id, event.target.checked)} /> done
              </label>
            )}
            {item.id === 'reply' && item.state !== 'done' && (
              <span className="close-actions">
                <ActionButton className="btn btn-small" disabled={running} onClick={() => step({ step: 'resolve-reply' })} title="Claude drafts the 'it is fixed' reply for CS into the reply box; nothing is posted">
                  {replyDraft ? 'Draft it again' : 'Draft the reply'}
                </ActionButton>
                <a className="btn btn-small" href="#wk-reply">
                  Read and send
                </a>
              </span>
            )}
          </li>
        ))}
      </ul>
      <div className="wk-actions">
        {!sure ? (
          <button className="btn btn-primary" disabled={running || !(view.ready || view.ticketDone)} onClick={() => setSure(true)} title={view.ready || view.ticketDone ? undefined : 'Finish the items above first'}>
            Close as fixed
          </button>
        ) : (
          <>
            <span>{target}, and the investigation closes. Go?</span>
            <ActionButton
              className="btn btn-primary"
              onClick={() => {
                setSure(false)
                return resolveWork(id)
                  .then((next) => {
                    setView(next)
                    onChanged()
                  })
                  .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
              }}
            >
              Yes, close it
            </ActionButton>
            <button className="btn" onClick={() => setSure(false)}>
              Not yet
            </button>
          </>
        )}
        <span className="muted">The reply to CS is separate: it is posted only when you press Send.</span>
      </div>
      {error && <div className="action-last-problem">{error}</div>}
    </NeedsYou>
  )
}
