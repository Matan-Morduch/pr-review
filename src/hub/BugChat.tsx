import { BtwPanel } from '../components/BtwPanel'
import { BtwHint } from '../components/BtwHint'
import { btwQuestion, isBtw } from '../lib/btw'
import { useBtw } from '../lib/useBtw'
import { ActionButton } from '../components/ActionButton'
import { ClaudeAnswer } from '../components/ClaudeAnswer'
import type React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { dismissAutomationNotice, fetchJobs, type JobView, requestJob, stopJob } from '../api'
import { ClaudeText } from '../components/Markdown'
import { bugSessionOf, sideJobOf } from './bugSession'
import { chatOf, chatSize, isChatAbout, type Size } from './jobs'

const OPEN_KEY = 'pr-review.bug-chat-open'
const SIZE_KEY = 'pr-review.bug-chat-size'

const readSize = (): Size | null => {
  try {
    const kept = JSON.parse(window.localStorage.getItem(SIZE_KEY) ?? 'null') as Partial<Size> | null
    return kept && typeof kept.width === 'number' && typeof kept.height === 'number' ? { width: kept.width, height: kept.height } : null
  } catch {
    return null
  }
}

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
  const panel = useRef<HTMLElement>(null)
  const smallest = useRef<Size | null>(null)
  const [size, setSize] = useState<Size | null>(readSize)
  const limits = () => {
    const holder = panel.current?.parentElement
    const least = smallest.current ?? { width: 520, height: Math.round(window.innerHeight * 0.62) }
    return { least, most: { width: (holder?.clientWidth ?? window.innerWidth) - 40, height: (holder?.clientHeight ?? window.innerHeight) - 80 } }
  }
  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = panel.current
    if (!box) return
    event.preventDefault()
    if (!smallest.current) smallest.current = size ? { width: Math.min(520, box.offsetWidth), height: Math.min(Math.round(window.innerHeight * 0.62), box.offsetHeight) } : { width: box.offsetWidth, height: box.offsetHeight }
    const from = { x: event.clientX, y: event.clientY, width: box.offsetWidth, height: box.offsetHeight }
    const grip = event.currentTarget
    grip.setPointerCapture(event.pointerId)
    let latest: Size | null = null
    const onMove = (moved: PointerEvent) => {
      const { least, most } = limits()
      latest = chatSize({ width: from.width + (from.x - moved.clientX), height: from.height + (from.y - moved.clientY) }, least, most)
      setSize(latest)
    }
    const onUp = () => {
      grip.removeEventListener('pointermove', onMove)
      grip.removeEventListener('pointerup', onUp)
      grip.removeEventListener('pointercancel', onUp)
      try {
        if (latest) window.localStorage.setItem(SIZE_KEY, JSON.stringify(latest))
      } catch {
        return
      }
    }
    grip.addEventListener('pointermove', onMove)
    grip.addEventListener('pointerup', onUp)
    grip.addEventListener('pointercancel', onUp)
  }
  const turns = chatOf(bugId, jobs)
  const waiting = sending || turns.some((turn) => turn.answer === null)
  const unread = jobs.filter((job) => isChatAbout(bugId, job) && job.needsYou)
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
  const sideJob = sideJobOf(bugId, jobs)
  const session = bugSessionOf(bugId, jobs)
  const btw = useBtw(sideJob ? { kind: 'job', id: sideJob } : null)
  const send = () => {
    const message = draft.trim()
    const question = btwQuestion(message)
    if (question !== null) {
      if (!sideJob) setError('Send a normal message first: /btw asks a copy of the session of this bug, and it has none yet.')
      else if (question) return btw.ask(question).then((asked) => asked && setDraft(''))
      return
    }
    if (!message || waiting) return
    setSending(true)
    setError(null)
    return requestJob(project, { kind: 'chat', subject: bugId, input: { bug: bugId, message } })
      .then((answer) => {
        setJobs(answer.jobs)
        setDraft('')
      })
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setSending(false))
  }
  const stop = () => {
    const running = turns.findLast((turn) => turn.answer === null)
    if (!running) return
    setError(null)
    return stopJob(project, running.id)
      .then((answer) => {
        setJobs(answer.jobs)
        setDraft((typed) => (typed.trim() ? typed : running.question))
      })
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  }
  if (!open)
    return (
      <button className="btn btn-primary bug-chat-toggle" onClick={() => setOpen(true)} title={session === 'worked' ? 'Talk with the Claude session that worked on this bug' : 'Ask Claude about this bug'}>
        {waiting && <span className="spinner" />}
        Chat{unread.length > 0 ? ` · ${unread.length} new` : ''}
      </button>
    )
  return (
    <aside className="bug-chat claude-chat" aria-label={`Chat about ${bugId}`} ref={panel} style={size ? { width: size.width, height: size.height } : undefined}>
      <div className="bug-chat-grip" onPointerDown={startResize} title="Drag to make the chat larger" />
      <header className="bug-chat-head">
        <strong>Chat about {bugId}</strong>
        <span className="file-spacer" />
        <button className="link-button" onClick={() => setOpen(false)}>
          Hide
        </button>
      </header>
      <div className="bug-chat-turns">
        {turns.length === 0 && <p className="muted">{session === 'worked' ? 'Ask anything about this bug. It is the same Claude session that worked on it, so it remembers what it found. It answers only and changes nothing.' : 'Ask anything about this bug. Nobody worked on it yet, so your first message starts its Claude session; an investigation or a fix later goes on in the same one. It answers only and changes nothing.'}</p>}
        {turns.map((turn) => (
          <div key={turn.id}>
            <div className="bug-chat-you">{turn.question}</div>
            {turn.answer === null ? (
              <div className="bug-chat-claude muted">
                <span className="spinner" />
                {turn.state === 'queued' ? 'Waits until the other work on this bug is finished…' : 'Claude is answering…'}
              </div>
            ) : turn.stopped ? (
              <div className="bug-chat-claude muted">You stopped this one before Claude finished. Anything it had already changed stays as it is; ask it what it did if you are not sure.</div>
            ) : (
              <div className={turn.state === 'failed' ? 'bug-chat-claude hub-text-changed' : 'bug-chat-claude'}>{turn.answer ? <ClaudeAnswer text={turn.answer} /> : 'No answer.'}</div>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      {error && <div className="banner banner-error">{error}</div>}
      <BtwPanel btw={btw} />
      <BtwHint draft={draft} />
      <div className="bug-chat-write">
        <textarea
          className={isBtw(draft) ? 'btw-mode' : undefined}
          value={draft}
          placeholder={waiting ? 'Claude is working. Stop puts your message back here to edit; /btw asks a copy now.' : 'Write to Claude. Enter sends, Shift+Enter starts a new line. /btw asks a copy on the side.'}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey) return
            event.preventDefault()
            send()
          }}
        />
        {waiting && !sending && !isBtw(draft) ? (
          <ActionButton className="btn" onClick={stop} title="Stops Claude now and puts your message back in the box, so you can change it and send it again">
            Stop
          </ActionButton>
        ) : (
          <ActionButton className="btn btn-primary" disabled={(waiting && !isBtw(draft)) || draft.trim() === ''} onClick={send}>
            {isBtw(draft) ? (btw.running ? 'A /btw is answering…' : 'Ask /btw') : 'Send'}
          </ActionButton>
        )}
      </div>
    </aside>
  )
}
