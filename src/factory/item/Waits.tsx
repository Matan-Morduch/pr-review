import { useState } from 'react'
import { checkWaitsNow, pingSupport, startWait, stopWait, waitAgainFor } from '../../api'
import { DEFAULT_WAIT_DAYS, pingDraft, type Wait } from '../../hub/waits'
import { Btn, Sheet, showToast } from '../ui/kit'
import { useKept } from './store'
import { copyText } from '../../lib/copyText'

type Run = (work: () => Promise<unknown>) => Promise<void>

const WaitForm = ({ ticket, wait, run, onClose }: { ticket: string; wait: Wait | null; run: Run; onClose: () => void }) => {
  const [reason, setReason] = useKept(`wait:${ticket}`, 'reason', wait?.reason ?? '')
  const [thread, setThread] = useKept(`wait:${ticket}`, 'thread', wait?.thread ?? '')
  const [days, setDays] = useKept(`wait:${ticket}`, 'days', String(DEFAULT_WAIT_DAYS))
  const [onTicket, setOnTicket] = useState(wait?.onTicket ?? true)
  const count = Number(days)
  const leave = () => {
    for (const forget of [setReason, setThread, setDays]) forget('')
    onClose()
  }
  return (
    <Sheet
      title="Wait for an answer"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={leave}>Cancel</Btn>
          <Btn look="primary" disabled={!reason.trim() || !(count >= 1 && count <= 60)} onClick={() => run(() => startWait({ ticket, reason: reason.trim(), thread: thread.trim(), days: count, onTicket })).then(leave)}>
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
        <input value={thread} onChange={(event) => setThread(event.target.value)} placeholder="Empty: it comes back only on the date" />
      </label>
      <label className="sf-field">
        <span className="sf-muted">Days without an answer</span>
        <input type="number" min={1} max={60} value={days} onChange={(event) => setDays(event.target.value)} />
      </label>
      <label className="sf-check">
        <input type="checkbox" checked={onTicket} onChange={(event) => setOnTicket(event.target.checked)} /> Also come back on a comment on {ticket}
      </label>
    </Sheet>
  )
}

// Asks again: the text is yours to change, and nothing goes out before you press Send.
export const ReminderSheet = ({ wait, run, onClose }: { wait: Wait; run: Run; onClose: () => void }) => {
  const [text, setText] = useKept(`wait:${wait.ticket}`, 'ping', wait.ping || pingDraft(wait))
  const leave = () => {
    setText('')
    onClose()
  }
  const copy = () => copyText(text).then(() => showToast('The text is copied. Paste it where you asked.'))
  return (
    <Sheet
      title={wait.state === 'timeout' ? 'No answer yet' : 'Send a reminder'}
      onClose={onClose}
      actions={
        <>
          <Btn onClick={() => run(() => stopWait(wait.ticket)).then(leave)}>Stop waiting</Btn>
          <Btn onClick={() => run(() => waitAgainFor(wait.ticket, DEFAULT_WAIT_DAYS)).then(leave)}>Wait {DEFAULT_WAIT_DAYS} more days</Btn>
          <Btn look={wait.thread ? 'plain' : 'primary'} disabled={!text.trim()} onClick={copy}>
            Copy the text
          </Btn>
          {wait.thread && (
            <Btn look="primary" disabled={!text.trim()} onClick={() => run(() => pingSupport(wait.ticket, text.trim())).then(leave)}>
              Send the reminder
            </Btn>
          )}
        </>
      }
    >
      <span className="sf-muted">
        {wait.reason}. {wait.thread ? 'The reminder is posted as you, in the thread.' : 'There is no thread, so the app cannot post it: copy it to where you asked.'}
      </span>
      <label className="sf-field">
        <span className="sf-muted">The reminder</span>
        <textarea rows={3} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
    </Sheet>
  )
}

export const Waits = ({ ticket, wait, run, onClose }: { ticket: string; wait: Wait | null; run: Run; onClose: () => void }) => {
  const [edit, setEdit] = useState(false)
  if (!wait || edit) return <WaitForm ticket={ticket} wait={wait} run={run} onClose={onClose} />
  if (wait.state === 'timeout') return <ReminderSheet wait={wait} run={run} onClose={onClose} />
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
