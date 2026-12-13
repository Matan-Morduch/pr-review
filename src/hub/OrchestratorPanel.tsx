import { plainTool } from '../lib/plainRun'
import { keptForMatan } from '../work/runAsYou'
import { ClaudeAnswer } from '../components/ClaudeAnswer'
import { useLockScroll } from '../lib/useLockScroll'
import { useCallback, useEffect, useRef, useState } from 'react'
import { unqueueWork, fetchOrchestrator, orchestratorEventsUrl, relayOrchestratorAnswer, resetOrchestrator, runOrchestratorAction, runOrchestrator, sendOrchestratorHandoff, stopOrchestrator } from '../api'
import { ActionButton } from '../components/ActionButton'
import { ClaudeText } from '../components/Markdown'
import { BtwPanel } from '../components/BtwPanel'
import { BtwHint } from '../components/BtwHint'
import { btwQuestion, isBtw } from '../lib/btw'
import { useBtw } from '../lib/useBtw'
import { formatDuration, useElapsed } from '../lib/duration'
import { keyLabel, keyPressed, keysOf } from '../lib/settings'
import { timeAgo } from '../lib/time'
import { useRunStream } from '../review/useClaudeRun'
import { setUrlParams, useUrlParam } from '../lib/urlParam'
import { type ActionStatus, MODEL_LABEL, type OrchestratorAction, type OrchestratorView } from './orchestrator'
import { useTopic } from '../lib/stream/useTopic'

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

const ACTION_STATUS: Record<ActionStatus, string> = { proposed: 'waiting for your click', running: 'working…', done: 'done', started: 'agent started', failed: 'failed', skipped: 'skipped' }

const actionTitle = (action: OrchestratorAction) =>
  action.kind === 'state' ? `Move ${action.ticket} to ${action.state}` : action.kind === 'comment' ? `Comment on ${action.ticket} in Linear` : action.kind === 'slack' ? 'Reply in the Slack thread' : action.kind === 'command' ? `Run as you: ${action.why ?? 'a command'}` : `New agent for ${action.ticket}`

const ACTION_BUTTON: Record<OrchestratorAction['kind'], { label: string; hint: string }> = {
  state: { label: 'Move', hint: 'Changes the state in Linear now' },
  agent: { label: 'Start the agent', hint: 'Starts a Claude agent on the project machine; it opens draft pull requests' },
  comment: { label: 'Post the comment', hint: 'Posts exactly this text as you on the Linear ticket' },
  slack: { label: 'Send the reply', hint: 'The orchestrator posts exactly this text as you in the Slack thread' },
  command: { label: 'Run as me…', hint: 'Runs exactly this command, as you, in that folder on the project machine. You confirm first.' },
}

const ActionCards = ({ actions, run }: { actions: OrchestratorAction[]; run: (index: number, skip: boolean) => unknown }) => {
  const open = actions.map((action, index) => ({ action, index })).filter(({ action }) => action.status === 'proposed' && action.kind !== 'command')
  const [confirming, setConfirming] = useState<number | null>(null)
  return (
    <div className="orch-actions">
      {open.length > 1 && (
        <div className="orch-actions-head">
          <span className="muted">
            {open.length} actions waiting for you
          </span>
          <span className="file-spacer" />
          <ActionButton className="btn btn-primary" onClick={() => Promise.all(open.map(({ index }) => run(index, false)))}>
            Do all {open.length}
          </ActionButton>
        </div>
      )}
      {actions.map((action, index) => (
        <div className={`handoff orch-action orch-action-${action.status}`} key={index}>
          <div className="handoff-head">
            <strong>{actionTitle(action)}</strong>
            <span className={action.status === 'failed' ? 'action-last-problem' : 'muted'}>{ACTION_STATUS[action.status]}</span>
            <span className="file-spacer" />
            {action.status === 'started' && action.jobId && (
              <a className="btn" href={`?agent=${action.jobId}`}>
                Watch the agent
              </a>
            )}
            {action.kind === 'command' && confirming === index && (action.status === 'proposed' || action.status === 'failed') && (
              <>
                <span>Run it as you now?</span>
                <button className="btn" onClick={() => setConfirming(null)}>
                  Not yet
                </button>
                <ActionButton
                  className="btn btn-primary"
                  onClick={() => {
                    setConfirming(null)
                    return run(index, false)
                  }}
                >
                  Yes, run it
                </ActionButton>
              </>
            )}
            {(action.status === 'proposed' || action.status === 'failed') && !(action.kind === 'command' && confirming === index) && (
              <>
                <ActionButton className="btn" onClick={() => run(index, true)}>
                  Skip
                </ActionButton>
                {action.kind === 'command' && keptForMatan(action.text) ? (
                  <span className="muted">The repo keeps this command for you</span>
                ) : (
                  <ActionButton className="btn btn-primary" onClick={() => (action.kind === 'command' ? setConfirming(index) : run(index, false))} title={ACTION_BUTTON[action.kind].hint}>
                    {action.status === 'failed' ? (action.kind === 'command' ? 'Run again…' : 'Try again') : action.kind === 'state' ? `Move to ${action.state}` : ACTION_BUTTON[action.kind].label}
                  </ActionButton>
                )}
              </>
            )}
          </div>
          {action.thread && (
            <a className="muted" href={action.thread} target="_blank" rel="noreferrer">
              The thread
            </a>
          )}
          {action.kind === 'command' ? (
            <>
              <div className="muted">
                in <code>{action.cwd}</code>
              </div>
              <pre className="orch-command">{action.text}</pre>
              {action.status === 'running' && <div className="muted">Running on the project machine… The output goes back to the orchestrator when it ends.</div>}
              {action.output !== undefined && (
                <details className="orch-command-output" open={action.status === 'failed'}>
                  <summary>
                    Output · {action.exitCode === null || action.exitCode === undefined ? 'stopped' : `exit ${action.exitCode}`}
                  </summary>
                  <pre>{action.output || '(nothing printed)'}</pre>
                </details>
              )}
            </>
          ) : (
            action.text && <div className="improve-note-text">{action.text}</div>
          )}
          {action.detail && <div className={action.status === 'failed' ? 'action-last-problem' : 'muted'}>{action.detail}</div>}
        </div>
      ))}
    </div>
  )
}

export const OrchestratorPanel = ({ ticket, embedded = false }: { ticket: string; embedded?: boolean }) => {
  const [view, setView] = useState<OrchestratorView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraftText] = useState(() => readMap(DRAFTS_KEY)[ticket] ?? '')
  const [openState, setOpenState] = useState(() => readMap(OPEN_KEY)[ticket] !== 'closed')
  const open = embedded || openState
  const run = useRunStream(open ? orchestratorEventsUrl(ticket) : null)
  const end = useRef<HTMLDivElement>(null)
  const [sending, setSending] = useState<string | null>(null)
  const busySending = useRef(false)
  const [fullState, setFull] = useState(() => new URLSearchParams(window.location.search).get('orchestrator') !== null)
  const full = fullState && !embedded
  const focusParam = useUrlParam('orchestrator')
  const hadFocus = useRef(focusParam !== null)
  useEffect(() => {
    if (focusParam !== null) {
      setOpenState(true)
      setFull(true)
    } else if (hadFocus.current) setFull(false)
    hadFocus.current = focusParam !== null
  }, [focusParam])
  const changeFull = (next: boolean) => {
    setFull(next)
    if (!next && new URLSearchParams(window.location.search).get('orchestrator') !== null) setUrlParams({ orchestrator: null })
  }
  useLockScroll(full)
  useEffect(() => {
    if (!full) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && changeFull(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [full])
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
  const waiting = (view?.queued.length ?? 0) > 0 || view?.messages.some((message) => message.handoffs?.some((handoff) => handoff.state === 'sent') || message.actions?.some((action) => action.status === 'running')) === true
  const reload = useCallback(() => act(() => fetchOrchestrator(ticket)), [ticket, act])
  useTopic(open ? ['orchestrators', 'runs', 'work'] : null, reload, { downMs: waiting ? 8000 : 60_000, first: false })
  const setDraft = (text: string) => {
    setDraftText(text)
    writeEntry(DRAFTS_KEY, ticket, text)
  }
  const setOpen = (next: boolean) => {
    setOpenState(next)
    writeEntry(OPEN_KEY, ticket, next ? '' : 'closed')
  }
  const liveText =
    run?.status === 'running'
      ? run.events
          .filter((event) => event.t === 'text')
          .map((event) => event.text)
          .join('\n\n')
      : ''
  const liveTool = run?.status === 'running' ? run.events.filter((event) => event.t === 'tool').slice(-1)[0]?.text : undefined
  const messageCount = view?.messages.length ?? 0
  useEffect(() => {
    if (open && (messageCount > 0 || running || sending !== null)) end.current?.scrollIntoView({ block: 'nearest' })
  }, [open, messageCount, running, liveText.length, sending, full])
  const lead = view?.lead ?? null
  const btw = useBtw({ kind: 'orchestrator', ticket })
  const send = async (how: 'now' | 'queue' | 'side' = running ? 'queue' : 'now') => {
    const text = draft.trim()
    if (!text || busySending.current) return
    const question = how === 'side' ? text : btwQuestion(text)
    if (question !== null) {
      if (question && (await btw.ask(question))) setDraft('')
      return
    }
    if (how === 'queue' && !lead) return
    if (how === 'now' && running) return
    busySending.current = true
    if (how === 'now') setSending(text)
    setDraft('')
    const sent = await act(() => runOrchestrator(ticket, text, how === 'queue'))
    if (!sent) setDraft(text)
    setSending(null)
    busySending.current = false
  }
  return (
    <>
      {full && <div className="orchestrator-backdrop" onClick={() => changeFull(false)} />}
      <section className={full ? 'orchestrator orchestrator-full' : embedded ? 'orchestrator orchestrator-embedded' : 'orchestrator'} aria-label="Orchestrator">
        <div className="orchestrator-head">
          {embedded ? (
            <strong>{view?.lead ? 'Lead' : 'Orchestrator'}</strong>
          ) : (
            <button className="link-button orchestrator-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
              {open ? '▾' : '▸'} {view?.lead ? 'Lead' : 'Orchestrator'}
            </button>
          )}
          <span className="muted">
            {view ? `${view.lead ? 'the Spec Kit session of this ticket · ' : ''}on ${view.machine} · ${label(view.model)}` : ''}
          </span>
          {view?.lead && !embedded && <a href={`?work=${view.lead.id}`}>Open the work page</a>}
          <span className="file-spacer" />
          {open && !embedded && (
            <button className="btn" onClick={() => changeFull(!full)} title={full ? 'Back to the project page (Esc)' : 'Show this conversation over the whole window'}>
              {full ? 'Exit full screen' : 'Full screen'}
            </button>
          )}
          {open && running && (
            <ActionButton className="btn" onClick={() => act(() => stopOrchestrator(ticket))}>
              Stop
            </ActionButton>
          )}
          {open && !running && messageCount > 0 && !view?.lead && (
            <ActionButton className="btn" onClick={() => act(() => resetOrchestrator(ticket))} title="Forget this conversation. The next message starts a new session.">
              New conversation
            </ActionButton>
          )}
        </div>
        {open && (
          <>
            {error && <div className="banner banner-error">{error}</div>}
            {view?.lead && view.lead.workMessages > 0 && !embedded && (
              <p className="muted orchestrator-empty">
                The same Claude that wrote the spec and built the stack ({view.lead.workMessages} earlier messages on <a href={`?work=${view.lead.id}`}>the work page</a>). It sees every ticket and PR of {ticket} with each message, and changes code through workers in its build worktree.
              </p>
            )}
            {messageCount === 0 && !running && sending === null && !view?.lead && (
              <p className="muted orchestrator-empty">
                One Claude session for the whole project. It sees every ticket and PR of {ticket} with each message, and plans and answers; it does not change code. Ask it what is next, what blocks what, or what to tell a PR&apos;s session.
              </p>
            )}
            <div className="orchestrator-messages claude-chat">
              {view?.messages.map((message, position) => (
                <div className={`improve-message improve-message-${message.role}${message.failed ? ' improve-message-failed' : ''}`} key={position}>
                  <div className="improve-message-who muted">
                    {message.side ? (message.role === 'me' ? 'You · side question' : `Side answer · a copy of the lead${message.failed ? ' · failed' : ''}`) : message.role === 'me' ? (message.fromApp ? 'The app' : 'You') : `${view?.lead ? 'Lead' : 'Orchestrator'}${message.failed ? ' · failed' : ''}${message.model ? ` · ${label(message.model)}` : ''}`} · {timeAgo(message.at)}
                  </div>
                  {message.role === 'claude' ? <ClaudeAnswer text={message.text} /> : <div className="improve-note-text">{message.text}</div>}
                  {message.handoffs?.map((handoff, index) => (
                    <div className="handoff" key={index}>
                      <div className="handoff-head">
                        <strong>For the session of #{handoff.number}</strong>
                        <span className="muted">
                          {handoff.state === 'proposed' ? 'not sent' : handoff.state === 'sent' ? 'sent, working…' : handoff.state === 'answered' ? (handoff.relayed ? 'answered, given to the orchestrator' : 'answered') : 'failed'}
                        </span>
                        <span className="file-spacer" />
                        {(handoff.state === 'proposed' || handoff.state === 'failed') && (
                          <ActionButton className="btn btn-primary" onClick={() => act(() => sendOrchestratorHandoff(ticket, message.at, index))} title="Starts a turn in that PR's Claude session with this message">
                            {handoff.state === 'failed' ? 'Send again' : `Send to #${handoff.number}`}
                          </ActionButton>
                        )}
                        {(handoff.state === 'answered' || handoff.state === 'failed') && !handoff.relayed && handoff.answer && (
                          <ActionButton className="btn" onClick={() => act(() => relayOrchestratorAnswer(ticket, message.at, index))} disabled={running}>
                            Give the answer to the orchestrator
                          </ActionButton>
                        )}
                      </div>
                      <div className="improve-note-text">{handoff.text}</div>
                      {handoff.answer && (
                        <details>
                          <summary className="muted">Answer from #{handoff.number}</summary>
                          <ClaudeAnswer text={handoff.answer} />
                        </details>
                      )}
                    </div>
                  ))}
                  {message.actions && message.actions.length > 0 && <ActionCards actions={message.actions} run={(index, skip) => act(() => runOrchestratorAction(ticket, message.at, index, skip))} />}
                </div>
              ))}
              {view?.queued.map((message) => (
                <div className="improve-message improve-message-me" key={message.at}>
                  <div className="improve-message-who muted">
                    You · waits until the lead is free
                    {view.lead && (
                      <ActionButton
                        className="link-button queued-remove"
                        title="Take this message back: the lead never gets it"
                        onClick={() => {
                          const lead = view.lead
                          if (lead) return act(() => unqueueWork(lead.id, message.at).then(() => fetchOrchestrator(ticket)))
                        }}
                      >
                        Delete
                      </ActionButton>
                    )}
                  </div>
                  <div className="improve-note-text">{message.text}</div>
                </div>
              ))}
              {sending !== null && (
                <>
                  <div className="improve-message improve-message-me">
                    <div className="improve-message-who muted">You · now</div>
                    <div className="improve-note-text">{sending}</div>
                  </div>
                  <div className="improve-message improve-message-claude">
                    <div className="improve-message-who muted">
                      <span className="spinner" />
                      Sending to the orchestrator…
                    </div>
                  </div>
                </>
              )}
              {running && sending === null && (
                <div className="improve-message improve-message-claude">
                  <div className="improve-message-who muted">
                    <span className="spinner" />
                    Working · {formatDuration(elapsed)}
                    {liveTool ? ` · ${plainTool(liveTool)}` : ''}
                  </div>
                  {liveText && <ClaudeText text={liveText} />}
                </div>
              )}
              <div ref={end} />
            </div>
            <BtwPanel btw={btw} />
            <BtwHint draft={draft} who={lead ? 'the lead' : 'the orchestrator'} />
            <form
              className="improve-input"
              onSubmit={(event) => {
                event.preventDefault()
                void send()
              }}
            >
              <textarea
                className={isBtw(draft) ? 'btw-mode' : undefined}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (keyPressed('send', event.nativeEvent, 'always')) void send()
                }}
                placeholder={`Message the ${view?.lead ? 'lead' : 'orchestrator'} of ${ticket}${keysOf('send') ? ` (${keyLabel('send')} to send)` : ''}. /btw asks a copy on the side.`}
                rows={3}
              />
              {isBtw(draft) ? (
                <button className="btn btn-primary" type="submit" disabled={!btwQuestion(draft) || btw.running}>
                  {btw.running ? 'A /btw is answering…' : 'Ask /btw'}
                </button>
              ) : running && lead ? (
                <div className="orchestrator-send-busy">
                  <ActionButton
                    className="btn"
                    type="button"
                    disabled={!draft.trim() || btw.running}
                    onClick={() => send('side')}
                    title="A copy of the lead answers now, from what it knows and read-only checks. It changes nothing, and the lead never sees it."
                  >
                    Ask on the side
                  </ActionButton>
                  <ActionButton className="btn btn-primary" type="button" disabled={!draft.trim()} onClick={() => send('queue')} title="The lead gets it as soon as its current run ends">
                    Send when free
                  </ActionButton>
                </div>
              ) : (
                <button className="btn btn-primary" type="submit" disabled={(running && !isBtw(draft)) || sending !== null || !draft.trim()}>
                  {sending !== null && <span className="spinner" />}
                  Send
                </button>
              )}
            </form>
          </>
        )}
      </section>
    </>
  )
}
