import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchOrchestrator, orchestratorEventsUrl, resetOrchestrator, runOrchestrator, stopOrchestrator } from '../api'
import { ClaudeText } from '../components/Markdown'
import { formatDuration, useElapsed } from '../lib/duration'
import { keyLabel, keyPressed, keysOf } from '../lib/settings'
import { timeAgo } from '../lib/time'
import { useRunStream } from '../review/useClaudeRun'
import { MODEL_LABEL, ORCHESTRATOR_FALLBACK, ORCHESTRATOR_MODEL, type OrchestratorView } from './orchestrator'

const DRAFTS_KEY = 'pr-review.orchestrator-drafts'
const OPEN_KEY = 'pr-review.orchestrator-open'

const readMap = (key: string): Record<string, string> => {
  try {
    return (JSON.parse(window.localStorage.getItem(key) ?? '{}') as Record<string, string>) ?? {}
  } catch {
    return {}
  }
}

const writeEntry = (key: string, ticket: string, value: string) => {
  try {
    const { [ticket]: _dropped, ...rest } = readMap(key)
    window.localStorage.setItem(key, JSON.stringify(value === '' ? rest : { ...rest, [ticket]: value }))
  } catch {
    return
  }
}

const label = (model: string) => MODEL_LABEL[model] ?? model

export const OrchestratorPanel = ({ ticket }: { ticket: string }) => {
  const [view, setView] = useState<OrchestratorView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraftText] = useState(() => readMap(DRAFTS_KEY)[ticket] ?? '')
  const [open, setOpenState] = useState(() => readMap(OPEN_KEY)[ticket] !== 'closed')
  const run = useRunStream(open ? orchestratorEventsUrl(ticket) : null)
  const end = useRef<HTMLDivElement>(null)
  const running = run?.status === 'running' || (run === null && view?.running === true)
  const elapsed = useElapsed(run?.status === 'running' ? run.startedAt : null)
  const runState = run ? `${run.id}:${run.status}` : null
  const act = useCallback(async (work: () => Promise<OrchestratorView>) => {
    try {
      setView(await work())
      setError(null)
      return true
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      return false
    }
  }, [])
  useEffect(() => {
    void act(() => fetchOrchestrator(ticket))
  }, [ticket, runState, act])
  const setDraft = (text: string) => {
    setDraftText(text)
    writeEntry(DRAFTS_KEY, ticket, text)
  }
  const setOpen = (next: boolean) => {
    setOpenState(next)
    writeEntry(OPEN_KEY, ticket, next ? '' : 'closed')
  }
  const liveText = run?.status === 'running' ? run.events.filter((event) => event.t === 'text').map((event) => event.text).join('\n\n') : ''
  const liveTool = run?.status === 'running' ? run.events.filter((event) => event.t === 'tool').slice(-1)[0]?.text : undefined
  const messageCount = view?.messages.length ?? 0
  useEffect(() => {
    if (open && (messageCount > 0 || running)) end.current?.scrollIntoView({ block: 'nearest' })
  }, [open, messageCount, running, liveText.length])
  const send = async () => {
    const text = draft.trim()
    if (!text || running) return
    if (await act(() => runOrchestrator(ticket, text))) setDraft('')
  }
  const onFallback = view?.model === ORCHESTRATOR_FALLBACK
  return (
    <section className="orchestrator" aria-label="Orchestrator">
      <div className="orchestrator-head">
        <button className="link-button orchestrator-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? '▾' : '▸'} Orchestrator
        </button>
        <span className="muted">
          {view ? `on ${view.machine} · ${label(view.model)}` : ''}
          {view && !onFallback ? ` · switches to ${label(ORCHESTRATOR_FALLBACK)} by itself when ${label(ORCHESTRATOR_MODEL)} runs out` : ''}
          {view && onFallback && view.fallbackUntil ? ` · ${label(ORCHESTRATOR_MODEL)} ran out, trying it again at ${new Date(view.fallbackUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
        </span>
        <span className="file-spacer" />
        {open && running && (
          <button className="btn" onClick={() => void act(() => stopOrchestrator(ticket))}>
            Stop
          </button>
        )}
        {open && !running && messageCount > 0 && (
          <button className="btn" onClick={() => void act(() => resetOrchestrator(ticket))} title="Forget this conversation. The next message starts a new session.">
            New conversation
          </button>
        )}
      </div>
      {open && (
        <>
          {error && <div className="banner banner-error">{error}</div>}
          {messageCount === 0 && !running && (
            <p className="muted orchestrator-empty">
              One Claude session for the whole project. It sees every ticket and PR of {ticket} with each message, and plans and answers; it does not change code. Ask it what is
              next, what blocks what, or what to tell a PR&apos;s session.
            </p>
          )}
          <div className="orchestrator-messages">
            {view?.messages.map((message, position) => (
              <div className={`improve-message improve-message-${message.role}${message.failed ? ' improve-message-failed' : ''}`} key={position}>
                <div className="improve-message-who muted">
                  {message.role === 'me' ? 'You' : `${message.failed ? 'Orchestrator · failed' : 'Orchestrator'}${message.model ? ` · ${label(message.model)}` : ''}`} · {timeAgo(message.at)}
                </div>
                {message.role === 'claude' ? <ClaudeText text={message.text} /> : <div className="improve-note-text">{message.text}</div>}
              </div>
            ))}
            {running && (
              <div className="improve-message improve-message-claude">
                <div className="improve-message-who muted">
                  <span className="spinner" />
                  Working · {formatDuration(elapsed)}
                  {liveTool ? ` · ${liveTool}` : ''}
                </div>
                {liveText && <ClaudeText text={liveText} />}
              </div>
            )}
            <div ref={end} />
          </div>
          <form
            className="improve-input"
            onSubmit={(event) => {
              event.preventDefault()
              void send()
            }}
          >
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (keyPressed('send', event.nativeEvent, 'always')) void send()
              }}
              placeholder={`Message the orchestrator of ${ticket}${keysOf('send') ? ` (${keyLabel('send')} to send)` : ''}`}
              rows={3}
            />
            <button className="btn btn-primary" type="submit" disabled={running || !draft.trim()}>
              Send
            </button>
          </form>
        </>
      )}
    </section>
  )
}
