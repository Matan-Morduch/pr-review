import { ScreenFullIcon, ScreenNormalIcon, SyncIcon } from '@primer/octicons-react'
import { keyHint, keyLabel, keyPressed, keysOf } from '../lib/settings'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchSentFromPr, fetchTranscript, sendFromPr, type Transcript } from '../api'
import { fromPrKey, splitToOrchestrator } from '../hub/orchestrator'
import { useHub } from '../hub/useHub'
import { formatDuration, useElapsed } from '../lib/duration'
import { timeAgo } from '../lib/time'
import { type ConsoleItem, labelPrompt, pendingQuestion, toConsoleItems } from '../lib/transcript'
import type { Review } from '../review/useReview'
import { ClaudeText } from './Markdown'

interface Props {
  review: Review
  pr: string
  draft: string
  onDraft: (text: string) => void
  onBack: () => void
  focus: boolean
  onToggleFocus: () => void
}

const PAGE = 300

interface Kept {
  transcript: Transcript
  limit: number
  loadedAt: string
}

const kept = new Map<string, Kept>()
const KEPT_SESSIONS = 8

const keep = (key: string, value: Kept) => {
  kept.delete(key)
  kept.set(key, value)
  for (const oldest of kept.keys()) {
    if (kept.size <= KEPT_SESSIONS) break
    kept.delete(oldest)
  }
}
const ALL = 5000

const RUN_LABEL: Record<string, string> = {
  order: 'Generating the review order',
  review: 'Working through your review',
  chat: 'Answering your message',
  explain: 'Explaining a change',
  ask: 'Answering a question on a line',
  reply: 'Answering a follow-up on a comment',
  fields: 'Listing the fields of a type',
}

const runLabel = (kind: string) => RUN_LABEL[kind.split(':')[0]] ?? kind

interface ToOrchestrator {
  ticket: string | null
  pr: number
  sent: string[]
  send: (text: string) => Promise<void>
}

const OrchestratorCard = ({ text, to }: { text: string; to: ToOrchestrator }) => {
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const sent = to.sent.includes(fromPrKey(to.pr, text))
  return (
    <div className="to-orchestrator">
      <div className="chat-who">
        For the orchestrator{to.ticket ? ` of ${to.ticket}` : ''}
        <span className="file-spacer" />
        {to.ticket ? (
          sent ? (
            <span className="hub-text-approved">Sent</span>
          ) : (
            <button
              className="btn btn-primary"
              disabled={sending}
              onClick={() => {
                setSending(true)
                setFailed(null)
                to.send(text).catch((failure: unknown) => setFailed(failure instanceof Error ? failure.message : String(failure))).finally(() => setSending(false))
              }}
            >
              {sending ? 'Sending…' : 'Send to the orchestrator'}
            </button>
          )
        ) : (
          <span className="muted">This PR is not in a project, so there is no orchestrator.</span>
        )}
      </div>
      <ClaudeText text={text} />
      {failed && <div className="hub-text-changed">{failed}</div>}
    </div>
  )
}

const Item = ({ item, onExpand, to }: { item: ConsoleItem; onExpand: () => void; to: ToOrchestrator }) => {
  if (item.type === 'assistant') {
    const { text, messages } = splitToOrchestrator(item.text)
    return (
      <div className="console-item console-claude">
        <div className="chat-who">
          Claude
          <span className="file-spacer" />
          <button className="icon-button console-expand" onClick={onExpand} title="Full screen: only this response" aria-label="Show this response in full screen">
            <ScreenFullIcon size={14} />
          </button>
        </div>
        <ClaudeText text={text} />
        {messages.map((message, position) => (
          <OrchestratorCard key={position} text={message} to={to} />
        ))}
      </div>
    )
  }
  if (item.type === 'tools') {
    return (
      <details className="console-item console-tools">
        <summary>
          {item.lines.length} tool call{item.lines.length === 1 ? '' : 's'}
          <span className="muted"> · {item.lines[item.lines.length - 1]}</span>
        </summary>
        {item.lines.map((line, position) => (
          <div className="run-event run-tool" key={position}>
            {line}
          </div>
        ))}
      </details>
    )
  }
  if (item.type === 'note') {
    return (
      <details className="console-item console-note">
        <summary>{item.label}</summary>
        <pre>{item.text}</pre>
      </details>
    )
  }
  if (item.folded) {
    return (
      <details className="console-item console-me">
        <summary>
          <span className="chat-who">You</span>
          <span className="pill">{item.label ?? 'Long message'}</span>
          <span className="console-gist">{item.gist ?? (item.label ? '' : item.text.slice(0, 120))}</span>
        </summary>
        <pre>{item.text}</pre>
      </details>
    )
  }
  return (
    <div className="console-item console-me">
      <div className="chat-who">You</div>
      <div className="chat-text">{item.text}</div>
    </div>
  )
}

export const ConsoleTab = ({ review, pr, draft, onDraft, onBack, focus, onToggleFocus }: Props) => {
  const { state, run, busy, queue } = review
  const target = state.target
  const { hub } = useHub()
  const prNumber = Number(pr.split('#')[1] ?? 0)
  const prRepo = pr.split('#')[0] ?? ''
  const ticket = hub?.projects.find((project) => project.prs.some((candidate) => candidate.number === prNumber && candidate.repo.toLowerCase() === prRepo.toLowerCase()))?.ticket ?? null
  const [sentToOrchestrator, setSentToOrchestrator] = useState<string[]>([])
  useEffect(() => {
    if (ticket) fetchSentFromPr(ticket).then((answer) => setSentToOrchestrator(answer.sent), () => undefined)
  }, [ticket])
  const to: ToOrchestrator = {
    ticket,
    pr: prNumber,
    sent: sentToOrchestrator,
    send: async (text) => {
      if (!ticket) return
      setSentToOrchestrator((await sendFromPr(ticket, prNumber, text)).sent)
    },
  }
  const keptKey = target ? `${pr}|${target.cwd}|${target.sessionId}` : null
  const remembered = keptKey ? kept.get(keptKey) : undefined
  const [transcript, setTranscript] = useState<Transcript | null>(remembered?.transcript ?? null)
  const [limit, setLimit] = useState(remembered?.limit ?? PAGE)
  const [loading, setLoading] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [loadedAt, setLoadedAt] = useState<string | null>(remembered?.loadedAt ?? null)
  const [expanded, setExpanded] = useState<number | null>(null)
  const stickToBottom = useRef(true)
  const scroller = useRef<HTMLDivElement>(null)
  const requestSeq = useRef(0)
  const sessionId = target?.sessionId ?? null
  const cwd = target?.cwd ?? null
  const elapsed = useElapsed(busy ? (run?.startedAt ?? null) : null)

  const load = useCallback(
    async (entries: number) => {
      if (!sessionId || !cwd) return
      const seq = ++requestSeq.current
      setLoading(true)
      try {
        const loaded = await fetchTranscript(pr, cwd, sessionId, entries)
        if (seq !== requestSeq.current) return
        const at = new Date().toISOString()
        setTranscript(loaded)
        setFailure(loaded.error ?? null)
        setLoadedAt(at)
        if (keptKey && !loaded.error) keep(keptKey, { transcript: loaded, limit: entries, loadedAt: at })
      } catch (error) {
        if (seq === requestSeq.current) setFailure(error instanceof Error ? error.message : String(error))
      } finally {
        if (seq === requestSeq.current) setLoading(false)
      }
    },
    [pr, cwd, sessionId, keptKey],
  )

  useEffect(() => {
    const known = keptKey ? kept.get(keptKey) : undefined
    setTranscript(known?.transcript ?? null)
    setLimit(known?.limit ?? PAGE)
    setLoadedAt(known?.loadedAt ?? null)
    setExpanded(null)
    stickToBottom.current = true
    void load(known?.limit ?? PAGE)
  }, [load, keptKey])

  const runState = run ? `${run.id}:${run.status}` : null
  const seenRunState = useRef(runState)
  useEffect(() => {
    if (seenRunState.current === runState) return
    seenRunState.current = runState
    if (run && run.status !== 'running') void load(limit)
  }, [runState, run, load, limit])

  useEffect(() => {
    const refresh = () => void load(limit)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [load, limit])

  useEffect(() => {
    const box = scroller.current
    if (!box) return
    const onScroll = () => {
      stickToBottom.current = box.clientHeight + box.scrollTop >= box.scrollHeight - 120
    }
    box.addEventListener('scroll', onScroll, { passive: true })
    return () => box.removeEventListener('scroll', onScroll)
  }, [sessionId])

  const liveEvents = run?.status === 'running' ? run.events : []
  useEffect(() => {
    if (stickToBottom.current) scroller.current?.scrollTo(0, scroller.current.scrollHeight)
  }, [transcript, liveEvents.length, queue.length])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('.menu-backdrop, .dialog-backdrop')) return
      const toggles = keyPressed('fullScreen', event) || keyPressed('fullScreenAlt', event)
      const leaves = (focus || expanded !== null) && keyPressed('leaveFullScreen', event, 'always')
      if (toggles || leaves) {
        event.preventDefault()
        if (expanded !== null) setExpanded(null)
        else onToggleFocus()
        return
      }
      if (event.key === 'Escape' && !(event.target instanceof HTMLTextAreaElement)) onBack()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onBack, focus, expanded, onToggleFocus])

  const items = useMemo(() => toConsoleItems(transcript?.entries ?? []), [transcript])
  const hidden = transcript ? transcript.total - transcript.entries.length : 0
  const expandedItem = expanded !== null ? items[expanded] : undefined
  const question = run?.status === 'running' ? pendingQuestion(run.kind, review.state.chat, items) : null

  const send = async () => {
    const text = draft.trim()
    if (!text || !target) return
    stickToBottom.current = true
    if (await review.sendChat(text)) onDraft('')
  }

  if (!target) {
    return (
      <div className="empty console-start">
        <p>No Claude session for this PR yet.</p>
        <button className="btn btn-primary" onClick={() => void review.startNewSession()} disabled={review.targetsLoading}>
          {review.targetsLoading ? 'Preparing the checkout…' : 'Start a Claude session'}
        </button>
        <p className="muted">It opens on this PR’s branch, creating the checkout if there is none. Claude starts with your first message. To continue an older session, pick it in Files changed → Review.</p>
      </div>
    )
  }

  return (
    <div className="console">
      <header className="console-head">
        <strong>Session {target.sessionId.slice(0, 8)}</strong>
        <span className="muted" title={target.cwd}>
          on dev-vm · {target.cwd}
        </span>
        <span className="file-spacer" />
        {loadedAt && <span className="muted">read {timeAgo(loadedAt)}</span>}
        <button className="btn" onClick={() => void load(limit)} disabled={loading}>
          <SyncIcon size={16} />
          {loading ? 'Reading…' : 'Refresh'}
        </button>
        <button
          className="icon-button"
          onClick={onToggleFocus}
          title={focus ? `Leave full screen${keyHint('leaveFullScreen', 'fullScreen', 'fullScreenAlt')}` : `Full screen: only the console${keyHint('fullScreen', 'fullScreenAlt')}`}
          aria-label={focus ? 'Leave full screen' : 'Full screen'}
          aria-pressed={focus}
        >
          {focus ? <ScreenNormalIcon size={16} /> : <ScreenFullIcon size={16} />}
        </button>
      </header>

      <div className="console-scroll" ref={scroller}>
      {failure && <div className="banner banner-error">Could not read the session: {failure}</div>}
      {transcript?.missing && (
        <div className="muted console-empty">This session has no history yet. It starts with your first request.</div>
      )}
      {hidden > 0 && (
        <button
          className="btn console-earlier"
          disabled={loading}
          onClick={() => {
            stickToBottom.current = false
            setLimit(ALL)
            void load(ALL)
          }}
        >
          Show {hidden} earlier entries
        </button>
      )}
      {!transcript && loading && (
        <div className="muted console-empty">
          <span className="spinner" />
          Reading the session…
        </div>
      )}

      <div className="console-items">
        {items.map((item, position) => (
          <Item item={item} key={position} onExpand={() => setExpanded(position)} to={to} />
        ))}

        {run?.status === 'running' && (
          <div className="console-item console-live">
            <div className="run-head">
              <span className="pill pill-running">
                <span className="spinner" />
                running · {formatDuration(elapsed)}
              </span>{' '}
              {runLabel(run.kind)}
              <span className="file-spacer" />
              <button className="btn" onClick={review.stop}>
                Stop
              </button>
            </div>
            {question && (
              <div className="console-asked">
                <div className="chat-who">You asked</div>
                <ClaudeText text={question} />
              </div>
            )}
            {liveEvents.map((event) => (
              <div className={`run-event run-${event.t}`} key={event.seq}>
                {event.t === 'text' ? <ClaudeText text={event.text} /> : event.text}
              </div>
            ))}
          </div>
        )}

        {queue.map((job, position) => (
          <div className="console-item console-me console-queued" key={job.id}>
            <div className="chat-who">
              You{' '}
              <span className="muted chat-note">
                · queued {position === 0 ? '· next for Claude' : `· ${position} ahead of it`}
              </span>
              <span className="file-spacer" />
              {job.kind === 'chat' && (
                <button className="link-button" onClick={() => review.unqueue(job.id)}>
                  Remove
                </button>
              )}
            </div>
            <div className="chat-text">{job.kind === 'chat' ? (labelPrompt(job.text) ?? job.text) : job.text}</div>
          </div>
        ))}
      </div>

      </div>

      {expandedItem?.type === 'assistant' && (
        <div className="console-full" role="dialog" aria-label="Claude response in full screen">
          <header className="console-full-head">
            <strong>Claude</strong>
            <span className="file-spacer" />
            <button
              className="icon-button"
              onClick={() => setExpanded(null)}
              title={`Leave full screen${keyHint('leaveFullScreen', 'fullScreen', 'fullScreenAlt')}`}
              aria-label="Leave full screen"
            >
              <ScreenNormalIcon size={16} />
            </button>
          </header>
          <div className="console-full-body">
            <ClaudeText text={expandedItem.text} />
          </div>
        </div>
      )}

      <div className="console-input">
        <textarea
          value={draft}
          placeholder={busy ? 'Claude is busy — your message is queued and sent when it is free' : `Message the session…${keysOf('send') ? `  (${keyLabel('send')} to send)` : ''}`}
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={(event) => {
            if (keyPressed('send', event.nativeEvent, 'always')) void send()
          }}
        />
        <button className="btn btn-primary" onClick={() => void send()} disabled={!draft.trim()}>
          {busy || queue.length > 0 ? 'Queue' : 'Send'}
        </button>
      </div>
    </div>
  )
}
