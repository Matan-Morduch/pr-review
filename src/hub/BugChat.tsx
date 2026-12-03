import { useCallback, useEffect, useRef, useState } from 'react'
import { dismissAutomationNotice, fetchJobs, type JobView, requestJob } from '../api'
import { ClaudeText } from '../components/Markdown'
import { chatOf } from './jobs'

const OPEN_KEY = 'pr-review.bug-chat-open'

const readOpen = () => {
  try {
    return window.localStorage.getItem(OPEN_KEY) === 'yes'
  } catch {
    return false
  }
}

export const BugChat = ({ project, bugId }: { project: string; bugId: string }) => {
  const [open, setOpenState] = useState(readOpen)
  const [jobs, setJobs] = useState<JobView[]>([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const turns = chatOf(bugId, jobs)
  const waiting = sending || turns.some((turn) => turn.answer === null)
  const unread = jobs.filter((job) => job.kind === 'chat' && job.subject === bugId && job.needsYou)
  const load = useCallback(() => {
    fetchJobs(project)
      .then((answer) => setJobs(answer.jobs))
      .catch(() => undefined)
  }, [project])
  useEffect(() => {
    load()
    const timer = window.setInterval(() => document.visibilityState === 'visible' && load(), waiting ? 3000 : 30_000)
    return () => window.clearInterval(timer)
  }, [load, waiting])
  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: 'end' })
  }, [open, turns.length, waiting])
  useEffect(() => {
    if (!open) return
    for (const job of unread) void dismissAutomationNotice(`job:${job.id}`).catch(() => undefined)
  }, [open, unread.map((job) => job.id).join(' ')])
  const setOpen = (next: boolean) => {
    setOpenState(next)
    try {
      window.localStorage.setItem(OPEN_KEY, next ? 'yes' : 'no')
    } catch {
      return
    }
  }
  const send = () => {
    const message = draft.trim()
    if (!message || waiting) return
    setSending(true)
    setError(null)
    requestJob(project, { kind: 'chat', subject: bugId, input: { bug: bugId, message } })
      .then((answer) => {
        setJobs(answer.jobs)
        setDraft('')
      })
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setSending(false))
  }
  if (!open)
    return (
      <button className="btn btn-primary bug-chat-toggle" onClick={() => setOpen(true)} title="Talk with the Claude session of this bug: the one that investigated it and wrote the fix">
        {waiting && <span className="spinner" />}
        Chat{unread.length > 0 ? ` · ${unread.length} new` : ''}
      </button>
    )
  return (
    <aside className="bug-chat" aria-label={`Chat about ${bugId}`}>
      <header className="bug-chat-head">
        <strong>Chat about {bugId}</strong>
        <span className="file-spacer" />
        <button className="link-button" onClick={() => setOpen(false)}>
          Hide
        </button>
      </header>
      <div className="bug-chat-turns">
        {turns.length === 0 && <p className="muted">Ask anything about this bug. It is the same Claude session that investigated it and wrote the fix, so it remembers what it found.</p>}
        {turns.map((turn) => (
          <div key={turn.id}>
            <div className="bug-chat-you">{turn.question}</div>
            {turn.answer === null ? (
              <div className="bug-chat-claude muted">
                <span className="spinner" />
                {turn.state === 'queued' ? 'Waits until the other work on this bug is finished…' : 'Claude is answering…'}
              </div>
            ) : (
              <div className={turn.state === 'failed' ? 'bug-chat-claude hub-text-changed' : 'bug-chat-claude'}>{turn.answer ? <ClaudeText text={turn.answer} /> : 'No answer.'}</div>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      {error && <div className="banner banner-error">{error}</div>}
      <div className="bug-chat-write">
        <textarea
          value={draft}
          placeholder={waiting ? 'Wait for the answer…' : 'Write to Claude. Enter sends, Shift+Enter starts a new line.'}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey) return
            event.preventDefault()
            send()
          }}
        />
        <button className="btn btn-primary" disabled={waiting || draft.trim() === ''} onClick={send}>
          Send
        </button>
      </div>
    </aside>
  )
}
