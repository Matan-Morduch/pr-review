import { plainAnswer, plainTool } from '../lib/plainRun'
import { Btn, Empty } from '../factory/ui/kit'
import { ActionButton } from './ActionButton'
import { BtwPanel } from './BtwPanel'
import { btwQuestion } from '../lib/btw'
import { draftId, takeOldConsoleDraft } from '../lib/drafts'
import { splitRequests } from '../review/requests'
import { Composer, Suggestions } from './Composer'
import { useMachines } from '../lib/machines'
import { SyncIcon } from '@primer/octicons-react'
import { keyPressed } from '../lib/settings'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchSentFromPr, fetchTranscript, sendFromPr, type Transcript } from '../api'
import { fromPrKey, splitToOrchestrator } from '../hub/orchestrator'
import { useHub } from '../hub/useHub'
import { formatDuration, useElapsed } from '../lib/duration'
import { timeAgo } from '../lib/time'
import { type ConsoleItem, labelPrompt, pendingQuestion, toConsoleItems } from '../lib/transcript'
import type { Review } from '../review/useReview'
import { ClaudeAnswer } from './ClaudeAnswer'
import { ClaudeText } from './Markdown'

interface Props {
  review: Review
  pr: string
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
  name: string
  pr: number
  sent: string[]
  send: (text: string) => Promise<void>
}

const OrchestratorCard = ({ text, to }: { text: string; to: ToOrchestrator }) => {
  const [failed, setFailed] = useState<string | null>(null)
  const sent = to.sent.includes(fromPrKey(to.pr, text))
  return (
    <div className="to-orchestrator">
      <div className="chat-who">
        For the orchestrator{to.ticket ? ` of ${to.name || to.ticket}` : ''}
        <span className="file-spacer" />
        {to.ticket ? (
          sent ? (
            <span className="hub-text-approved">Sent</span>
          ) : (
            <ActionButton
              className="btn"
              busyText="Sending…"
              onClick={() => {
                setFailed(null)
                return to.send(text).catch((failure: unknown) => setFailed(failure instanceof Error ? failure.message : String(failure)))
              }}
            >
              Send to the orchestrator
            </ActionButton>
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

const fromConversation = (text: string) => ({ sectionId: null, path: null, lineKey: null, lineLabel: 'From the conversation', excerpt: '', text })

const Item = ({ item, to, review }: { item: ConsoleItem; to: ToOrchestrator; review: Review }) => {
  if (item.type === 'assistant') {
    const { text: said, messages } = splitToOrchestrator(item.text)
    const { text, requests } = splitRequests(said)
    const asked = new Set(review.state.cycles.flatMap((cycle) => cycle.comments.map((comment) => comment.text.trim())))
    return (
      <div className="console-item console-claude">
        <div className="chat-who">Claude</div>
        <ClaudeAnswer text={text} />
        <Suggestions suggests={requests.map((request) => ({ text: request, added: asked.has(request) }))} onAdd={(request) => review.addComment(fromConversation(request))} />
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
          <span className="muted"> · {plainTool(item.lines[item.lines.length - 1])}</span>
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

export const ConsoleTab = ({ review, pr, onBack, focus, onToggleFocus }: Props) => {
  const { state, run, busy, queue } = review
  const target = state.target
  const { hub } = useHub()
  const prNumber = Number(pr.split('#')[1] ?? 0)
  const prRepo = pr.split('#')[0] ?? ''
  const owner = hub?.projects.find((project) => project.prs.some((candidate) => candidate.number === prNumber && candidate.repo.toLowerCase() === prRepo.toLowerCase()))
  const ticket = owner?.ticket ?? null
  const [sentToOrchestrator, setSentToOrchestrator] = useState<string[]>([])
  useEffect(() => {
    if (ticket) fetchSentFromPr(ticket).then((answer) => setSentToOrchestrator(answer.sent), () => undefined)
  }, [ticket])
  const to: ToOrchestrator = {
    ticket,
    name: owner?.title ?? '',
    pr: prNumber,
    sent: sentToOrchestrator,
    send: async (text) => {
      if (!ticket) return
      setSentToOrchestrator((await sendFromPr(ticket, prNumber, text)).sent)
    },
  }
  const composerDraft = draftId('console')
  useState(() => takeOldConsoleDraft(pr, composerDraft))
  const onTheSide = review.side.entries.filter((entry) => !entry.about)
  const machines = useMachines(pr)
  const keptKey = target ? `${pr}|${target.cwd}|${target.sessionId}` : null
  const remembered = keptKey ? kept.get(keptKey) : undefined
  const [transcript, setTranscript] = useState<Transcript | null>(remembered?.transcript ?? null)
  const [limit, setLimit] = useState(remembered?.limit ?? PAGE)
  const [loading, setLoading] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [loadedAt, setLoadedAt] = useState<string | null>(remembered?.loadedAt ?? null)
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
      const leaves = focus && keyPressed('leaveFullScreen', event, 'always')
      if (toggles || leaves) {
        event.preventDefault()
        onToggleFocus()
        return
      }
      if (event.key === 'Escape' && !(event.target instanceof HTMLTextAreaElement)) onBack()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onBack, focus, onToggleFocus])

  const items = useMemo(() => toConsoleItems(transcript?.entries ?? []), [transcript])
  const hidden = transcript ? transcript.total - transcript.entries.length : 0
  const question = run?.status === 'running' ? pendingQuestion(run.kind, review.state.chat, items) : null

  const ask = (text: string) => {
    stickToBottom.current = true
    const aside = btwQuestion(text)
    return aside === null ? review.askSession(text) : aside ? review.side.ask(aside) : false
  }

  const send = (text: string) => {
    stickToBottom.current = true
    return review.sendChat(text)
  }

  if (!target) {
    return (
      <div className="sf console-start">
        <Empty title="No Claude session for this PR yet.">
        <p>It opens on this PR’s branch, creating the checkout if there is none. Claude starts with your first message. To continue an older session, pick it from the session chip above.</p>
        <Btn onClick={() => review.startNewSession()} disabled={review.targetsLoading}>
          {review.targetsLoading ? 'Preparing the checkout…' : 'Start a Claude session'}
        </Btn>
        </Empty>
      </div>
    )
  }

  return (
    <div className="console">
      <header className="console-head">
        <strong>Session {target.sessionId.slice(0, 8)}</strong>
        <span className="muted" title={target.cwd}>
          {machines.prKnown ? `on ${machines.nameOf(machines.prMachine)} · ` : ''}{target.cwd}
        </span>
        <span className="file-spacer" />
        {loadedAt && <span className="muted console-read">read {timeAgo(loadedAt)}</span>}
        <ActionButton className="btn" onClick={() => load(limit)} disabled={loading}>
          <SyncIcon size={16} />
          {loading ? 'Reading…' : 'Refresh'}
        </ActionButton>
      </header>

      <div className="console-scroll" ref={scroller}>
      {failure && <div className="banner banner-error">Could not read the session: {failure}</div>}
      {transcript?.missing && (
        <div className="muted console-empty">{target.started ? `${machines.nameOf(machines.prMachine)} has no record of this session any more. What you asked and what Claude did is under Review cycles.` : 'This session has no history yet. It starts with your first request.'}</div>
      )}
      {hidden > 0 && (
        <ActionButton
          className="btn console-earlier"
          disabled={loading}
          onClick={() => {
            stickToBottom.current = false
            setLimit(ALL)
            return load(ALL)
          }}
        >
          Show {hidden} earlier entries
        </ActionButton>
      )}
      {!transcript && loading && (
        <div className="muted console-empty">
          <span className="spinner" />
          Reading the session…
        </div>
      )}

      <div className="console-items">
        {items.map((item, position) => (
          <Item item={item} key={position} to={to} review={review} />
        ))}

        {run?.status === 'running' && (
          <div className="console-item console-live">
            <div className="run-head">
              <span className="pill pill-running">
                <span className="spinner" />
                running · {formatDuration(elapsed)}
              </span>{' '}
              <span className="run-what">{runLabel(run.kind)}</span>
              <span className="file-spacer" />
              <ActionButton className="btn" onClick={() => review.stop()}>
                Stop
              </ActionButton>
            </div>
            {question && (
              <div className="console-asked">
                <div className="chat-who">You asked</div>
                <ClaudeText text={question} />
              </div>
            )}
            {liveEvents.map((event) => (
              <div className={`run-event run-${event.t}`} key={event.seq}>
                {event.t === 'text' ? <ClaudeText text={plainAnswer(event.text)} /> : event.t === 'tool' ? <span title={event.text}>{plainTool(event.text)}</span> : event.text}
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

      <BtwPanel btw={{ ...review.side, entries: onTheSide }} title="Answered on the side" about="by a copy of Claude while the session was busy; the session learns them with your next message" />
      <div className="console-input">
        <Composer
          draft={composerDraft}
          placeholder={busy ? 'Claude is busy: Send waits for it, Btw is answered by a copy of it now' : 'Message Claude about this PR'}
          running={busy}
          onAsk={ask}
          onSend={send}
        />
      </div>
    </div>
  )
}
