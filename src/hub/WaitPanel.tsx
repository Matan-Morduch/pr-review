import { HourglassIcon } from '@primer/octicons-react'
import { useCallback, useEffect, useState } from 'react'
import { checkWaitsNow, fetchWaits, pingSupport, startWait, stopWait, waitAgainFor, type WaitsView } from '../api'
import { ActionButton } from '../components/ActionButton'
import { timeAgo } from '../lib/time'
import { NeedsYou } from '../work/NeedsYou'
import { DEFAULT_WAIT_DAYS, type Wait, waitNote } from './waits'
import { setWaits } from './useWaits'
import '../work/work.css'

const POLL_MS = 60_000

const WaitForm = ({ ticket, wait, onSaved, onCancel, reasonHint, ticketFirst }: { ticket: string; wait: Wait | null; onSaved: (view: WaitsView) => void; onCancel: () => void; reasonHint: string; ticketFirst: boolean }) => {
  const [reason, setReason] = useState(wait?.reason ?? reasonHint)
  const [onTicket, setOnTicket] = useState(wait?.onTicket ?? ticketFirst)
  const [thread, setThread] = useState(wait?.thread ?? '')
  const [days, setDays] = useState(DEFAULT_WAIT_DAYS)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  return (
    <form
      className="wait-form"
      onSubmit={(event) => {
        event.preventDefault()
        setSaving(true)
        setError(null)
        startWait({ ticket, reason, thread, days, onTicket })
          .then(onSaved)
          .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
          .finally(() => setSaving(false))
      }}
    >
      <label>
        <span className="muted">Waiting for</span>
        <input className="wk-input" value={reason} onChange={(event) => setReason(event.target.value)} aria-label="What you wait for" />
      </label>
      <label className="wait-check">
        <input type="checkbox" checked={onTicket} onChange={(event) => setOnTicket(event.target.checked)} />
        <span>Wake on a new comment on {ticket} in Linear, from anyone but you</span>
      </label>
      <label>
        <span className="muted">Wake on a reply in this Slack thread (optional)</span>
        <input className="wk-input" value={thread} onChange={(event) => setThread(event.target.value)} placeholder="https://….slack.com/archives/C…/p…, or leave empty to wake only on the date" aria-label="Slack thread" spellCheck={false} />
      </label>
      <label className="wait-days">
        <span className="muted">or after</span>
        <input type="number" min={1} max={60} value={days} onChange={(event) => setDays(Number(event.target.value) || DEFAULT_WAIT_DAYS)} aria-label="Days to wait" />
        <span className="muted">days with no answer</span>
      </label>
      <div className="wk-actions">
        <button className="btn btn-primary" type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Start waiting'}
        </button>
        <button className="btn" type="button" onClick={onCancel}>
          Cancel
        </button>
        <span className="muted">Everything of {ticket} leaves the Desk until then.{thread.trim() || onTicket ? ' Checked every 30 minutes.' : ''}</span>
      </div>
      {error && <div className="banner banner-error">{error}</div>}
    </form>
  )
}

const PingCard = ({ wait, act }: { wait: Wait; act: (work: () => Promise<WaitsView>) => unknown }) => {
  const [text, setText] = useState(wait.ping ?? '')
  const [sure, setSure] = useState(false)
  return (
    <>
      <textarea className="wk-editor wk-reply" value={text} onChange={(event) => setText(event.target.value)} rows={3} aria-label="Ping for support" />
      <div className="wk-actions">
        {!wait.thread ? (
          <button className="btn btn-primary" disabled={!text.trim()} onClick={() => void navigator.clipboard?.writeText(text)} title="No thread is set, so the app cannot post it: paste it where you asked support">
            Copy the ping
          </button>
        ) : !sure ? (
          <button className="btn btn-primary" disabled={!text.trim()} onClick={() => setSure(true)}>
            Send the ping
          </button>
        ) : (
          <>
            <span>Post this in the support thread now, as you?</span>
            <ActionButton
              className="btn btn-primary"
              onClick={() => {
                setSure(false)
                return act(() => pingSupport(wait.ticket, text))
              }}
            >
              Yes, post it
            </ActionButton>
            <button className="btn" onClick={() => setSure(false)}>
              Not yet
            </button>
          </>
        )}
        <ActionButton className="btn" onClick={() => act(() => waitAgainFor(wait.ticket, DEFAULT_WAIT_DAYS))}>
          Wait {DEFAULT_WAIT_DAYS} more days
        </ActionButton>
        <ActionButton className="btn" onClick={() => act(() => stopWait(wait.ticket))}>
          Stop waiting
        </ActionButton>
      </div>
    </>
  )
}

export const WaitPanel = ({ ticket, reasonHint = 'Support OK to run the migration', ticketFirst = false }: { ticket: string; reasonHint?: string; ticketFirst?: boolean }) => {
  const [view, setView] = useState<WaitsView | null>(null)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    fetchWaits()
      .then(setView)
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  }, [])
  useEffect(() => {
    load()
    const timer = window.setInterval(load, POLL_MS)
    return () => window.clearInterval(timer)
  }, [load])
  const act = (work: () => Promise<WaitsView>) => {
    setError(null)
    return work()
      .then((next) => {
        setView(next)
        setWaits(next.waits)
      })
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  }
  if (!view) return null
  const wait = view.waits.find((candidate) => candidate.ticket === ticket) ?? null
  const now = new Date()
  const problem = error ?? view.error
  if (editing)
    return (
      <section className="wait-bar">
        <WaitForm
          ticket={ticket}
          wait={wait}
          reasonHint={reasonHint}
          ticketFirst={ticketFirst}
          onSaved={(saved) => {
            setView(saved)
            setWaits(saved.waits)
            setEditing(false)
          }}
          onCancel={() => setEditing(false)}
        />
      </section>
    )
  if (!wait)
    return (
      <div className="wait-start">
        <button className="btn" onClick={() => setEditing(true)} title="Hide this project from the Desk until support answers in a Slack thread, or until a number of days pass">
          <HourglassIcon size={14} /> Wait for an answer…
        </button>
      </div>
    )
  if (wait.state === 'waiting')
    return (
      <section className="wait-bar" aria-label="Waiting">
        <HourglassIcon size={14} />
        <span>
          <b>Waiting:</b> {waitNote(wait, now)}
        </span>
        {wait.thread && (
          <>
            <a href={wait.thread} target="_blank" rel="noreferrer">
              The thread
            </a>
            <span className="muted">{view.checking ? 'checking now…' : wait.checkedAt ? `checked ${timeAgo(wait.checkedAt)}` : 'not checked yet'}</span>
          </>
        )}
        {wait.onTicket && !wait.thread && <span className="muted">{wait.checkedAt ? `checked ${timeAgo(wait.checkedAt)}` : 'not checked yet'}</span>}
        <span className="file-spacer" />
        {(wait.thread || wait.onTicket) && (
          <ActionButton className="btn btn-small" disabled={view.checking} onClick={() => act(checkWaitsNow)}>
            Check now
          </ActionButton>
        )}
        <button className="btn btn-small" onClick={() => setEditing(true)}>
          Edit
        </button>
        <ActionButton className="btn btn-small" onClick={() => act(() => stopWait(ticket))}>
          Stop waiting
        </ActionButton>
        {problem && <div className="action-last-problem wait-problem">{problem}</div>}
      </section>
    )
  if (wait.state === 'answered' && wait.reply)
    return (
      <NeedsYou title={`${wait.reply.who} ${wait.reply.label === 'comment' ? `commented on ${wait.ticket}` : 'answered'}`} label="Your wait is over" note={`${wait.reason} · ${wait.reply.who}, ${timeAgo(wait.reply.at)} · ${wait.reply.label}`}>
        <blockquote className="wait-reply">{wait.reply.text}</blockquote>
        <div className="wk-actions">
          {wait.thread && (
            <a className="btn" href={wait.thread} target="_blank" rel="noreferrer">
              Open the thread
            </a>
          )}
          <ActionButton className="btn btn-primary" onClick={() => act(() => stopWait(ticket))}>
            Done waiting
          </ActionButton>
          <ActionButton className="btn" onClick={() => act(() => waitAgainFor(ticket, DEFAULT_WAIT_DAYS))}>
            Not it: keep waiting
          </ActionButton>
        </div>
        {problem && <div className="action-last-problem">{problem}</div>}
      </NeedsYou>
    )
  return (
    <NeedsYou title={waitNote(wait, now)} label="No answer yet" note={`${wait.reason} · asked ${timeAgo(wait.since)}${wait.pingSentAt ? ` · last ping ${timeAgo(wait.pingSentAt)}` : ''}. ${wait.thread ? 'A ping is drafted below; it is posted only after you confirm.' : 'A ping is drafted below to copy where you asked support.'}`}>
      <PingCard wait={wait} act={act} />
      {problem && <div className="action-last-problem">{problem}</div>}
    </NeedsYou>
  )
}
