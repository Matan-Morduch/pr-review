import { useState } from 'react'
import { checkWaitsNow, pingSupport, startWait, stopWait, waitAgainFor } from '../../api'
import { DEFAULT_WAIT_DAYS, type Wait } from '../../hub/waits'
import { Btn, Sheet, showToast } from '../ui/kit'

type Run = (work: () => Promise<unknown>) => Promise<void>

const WaitForm = ({ ticket, wait, run, onClose }: { ticket: string; wait: Wait | null; run: Run; onClose: () => void }) => {
  const [reason, setReason] = useState(wait?.reason ?? '')
  const [thread, setThread] = useState(wait?.thread ?? '')
  const [days, setDays] = useState(String(DEFAULT_WAIT_DAYS))
  const [onTicket, setOnTicket] = useState(wait?.onTicket ?? true)
  const count = Number(days)
  return (
    <Sheet
      title="Wait for an answer"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" disabled={!reason.trim() || !(count >= 1 && count <= 60)} onClick={() => run(() => startWait({ ticket, reason: reason.trim(), thread: thread.trim(), days: count, onTicket })).then(onClose)}>
            Wait
          </Btn>
        </>
      }
    >
      <span className="sf-muted">The item stays quiet until somebody answers or the days are over. The app reads the thread every 30 minutes.</span>
      <label className="sf-field">
        <span className="sf-muted">What you wait for</span>
        <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Product confirms the copy" />
      </label>
      <label className="sf-field">
        <span className="sf-muted">Slack thread (optional)</span>
        <input value={thread} onChange={(event) => setThread(event.target.value)} placeholder="Empty: only the date wakes it" />
      </label>
      <label className="sf-field">
        <span className="sf-muted">Days without an answer</span>
        <input type="number" min={1} max={60} value={days} onChange={(event) => setDays(event.target.value)} />
      </label>
      <label className="sf-check">
        <input type="checkbox" checked={onTicket} onChange={(event) => setOnTicket(event.target.checked)} /> Also wake on a comment on {ticket}
      </label>
    </Sheet>
  )
}

const Ping = ({ wait, run, onClose }: { wait: Wait; run: Run; onClose: () => void }) => {
  const [text, setText] = useState(wait.ping ?? '')
  const copy = () => navigator.clipboard.writeText(text).then(() => showToast('The ping is copied. Paste it where you asked.'))
  return (
    <Sheet
      title="No answer yet"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={() => run(() => stopWait(wait.ticket)).then(onClose)}>Stop waiting</Btn>
          <Btn onClick={() => run(() => waitAgainFor(wait.ticket, DEFAULT_WAIT_DAYS)).then(onClose)}>Wait {DEFAULT_WAIT_DAYS} more days</Btn>
          <Btn look={wait.thread ? 'plain' : 'primary'} disabled={!text.trim()} onClick={copy}>
            Copy the ping
          </Btn>
          {wait.thread && (
            <Btn look="primary" disabled={!text.trim()} onClick={() => run(() => pingSupport(wait.ticket, text.trim())).then(onClose)}>
              Send the ping
            </Btn>
          )}
        </>
      }
    >
      <span className="sf-muted">
        {wait.reason}. {wait.thread ? 'The ping is posted as you, in the thread.' : 'There is no thread, so the app cannot post it: copy it to where you asked.'}
      </span>
      <label className="sf-field">
        <span className="sf-muted">The ping</span>
        <textarea rows={3} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
    </Sheet>
  )
}

export const Waits = ({ ticket, wait, run, onClose }: { ticket: string; wait: Wait | null; run: Run; onClose: () => void }) => {
  const [edit, setEdit] = useState(false)
  if (!wait || edit) return <WaitForm ticket={ticket} wait={wait} run={run} onClose={onClose} />
  if (wait.state === 'timeout') return <Ping wait={wait} run={run} onClose={onClose} />
  return (
    <Sheet
      title="Waiting for an answer"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Close</Btn>
          <Btn onClick={() => setEdit(true)}>Change…</Btn>
          {(wait.thread || wait.onTicket) && <Btn onClick={() => run(checkWaitsNow)}>Check now</Btn>}
          <Btn look="primary" onClick={() => run(() => stopWait(ticket)).then(onClose)}>
            Stop waiting
          </Btn>
        </>
      }
    >
      <span className="sf-muted">{wait.reply ? `${wait.reply.who}: ${wait.reply.text}` : wait.reason}</span>
      {wait.thread && (
        <a href={wait.thread} target="_blank" rel="noreferrer">
          Open the thread
        </a>
      )}
    </Sheet>
  )
}
