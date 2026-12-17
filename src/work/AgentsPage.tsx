import { plainTool } from '../lib/plainRun'
import { BtwPanel } from '../components/BtwPanel'
import { BtwHint } from '../components/BtwHint'
import { btwQuestion, isBtw } from '../lib/btw'
import { useBtw } from '../lib/useBtw'
import { ClaudeAnswer } from '../components/ClaudeAnswer'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type AgentView, fetchAgents, fetchMachineLoads, fetchMachines, fetchAgentTranscript, markAgentSeen, messageAgent, retryAgent, type Transcript } from '../api'
import { ActionButton } from '../components/ActionButton'
import { ClaudeText } from '../components/Markdown'
import { toConsoleItems } from '../lib/transcript'
import { Drawer, HubTopBar } from '../hub/Chrome'
import { projectLink } from '../hub/hub'
import { StepTrack } from '../hub/StepTrack'
import { groupByMachine, usageText } from '../hub/agentMachines'
import type { MachineLoad } from '../hub/machinePick'
import { formatDuration, useElapsed } from '../lib/duration'
import { openPage } from '../lib/pageHistory'
import { timeAgo } from '../lib/time'
import { useTopic, watchTopics } from '../lib/stream/useTopic'
import { AGENT_TOPICS } from '../lib/topics'
import './work.css'

const CHECK_EVERY_MS = 5000
const LOAD_EVERY_MS = 30000

const prPage = (prUrl: string): string | null => {
  const found = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(prUrl)
  return found ? `?pr=${encodeURIComponent(`${found[1]}#${found[2]}`)}` : null
}

const follow = (href: string) => (event: { preventDefault: () => void }) => {
  event.preventDefault()
  openPage(href)
}

const consoleLink = (id: string) => `?agent=${encodeURIComponent(id)}`

const Working = ({ agent }: { agent: AgentView }) => {
  const elapsed = useElapsed(agent.startedAt)
  const pr = agent.prUrl ? prPage(agent.prUrl) : null
  return (
    <article className="agent-card">
      <div className="agent-head">
        <span className={agent.state === 'queued' ? 'agent-live agent-live-queued' : 'agent-live'} aria-label={agent.state === 'queued' ? 'Queued' : 'Working'}>
          <span className="agent-orbit" />
        </span>
        <div className="agent-what">
          <strong>{agent.subject || agent.title}</strong>
          <span className="muted">
            {agent.continuedIn ? agent.continuedIn.label : agent.title}
            {agent.ticket && (
              <>
                {' · '}
                <a href={projectLink(agent.ticket)} onClick={follow(projectLink(agent.ticket))} className="hub-code">
                  {agent.ticket}
                </a>
              </>
            )}
            {' · '}
            {agent.state === 'queued' ? `queued ${timeAgo(agent.createdAt)}` : agent.needsYou ? 'waiting for you' : agent.startedAt ? `working for ${formatDuration(elapsed)}` : 'working'}
          </span>
        </div>
        <a className="btn" href={agent.continuedIn?.href ?? agent.href} onClick={follow(agent.continuedIn?.href ?? agent.href)}>
          {agent.hasSession && !agent.continuedIn ? 'Console' : 'Open'}
        </a>
        {pr && (
          <a className="btn" href={pr} onClick={follow(pr)}>
            Open the PR
          </a>
        )}
      </div>
      {agent.steps && <StepTrack steps={agent.steps} />}
      {agent.state === 'running' && (
        <div className="agent-activity" title="The last thing Claude did">
          <span className="agent-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span className="agent-activity-text">{agent.activity || 'Starting…'}</span>
        </div>
      )}
    </article>
  )
}

const STATE_WORD: Record<AgentView['state'], string> = { queued: 'Queued', running: 'Working', done: 'Done', failed: 'Failed', stopped: 'Stopped' }

export const AgentsPage = () => {
  const [agents, setAgents] = useState<AgentView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const retry = async (id: string) => {
    setBusy(id)
    try {
      await retryAgent(id)
      setAgents((await fetchAgents()).jobs)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
    setBusy(null)
  }
  useEffect(() => {
    document.title = 'Agents at work — Software Factory'
    const load = () =>
      fetchAgents().then(
        (answer) => (setAgents(answer.jobs), setError(null)),
        (failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)),
      )
    return watchTopics([...AGENT_TOPICS, 'activity'], load, { downMs: CHECK_EVERY_MS })
  }, [])
  const [machines, setMachines] = useState<{ id: string; name: string }[]>([])
  const [loads, setLoads] = useState<MachineLoad[]>([])
  useEffect(() => {
    void fetchMachines(null).then((answer) => setMachines(answer.machines), () => undefined)
    const load = () => fetchMachineLoads(false).then((answer) => setLoads(answer.loads), () => undefined)
    void load()
    const timer = window.setInterval(() => document.visibilityState === 'visible' && void load(), LOAD_EVERY_MS)
    return () => window.clearInterval(timer)
  }, [])
  const working = (agents ?? []).filter((agent) => agent.state === 'running' || agent.state === 'queued')
  const byMachine = groupByMachine(working.map((agent) => ({ ...agent, machine: agent.machine ?? null })), machines)
  const finished = (agents ?? []).filter((agent) => agent.state !== 'running' && agent.state !== 'queued')
  return (
    <div className="app">
      <HubTopBar crumbs={[{ label: 'Agents at work' }]} />
      <Drawer current={{}} />
      <main className="hub-page wk-page">
        <div className="hub-head">
          <h1>Agents at work</h1>
          <span className="muted">
            {agents ? `${working.length} working or queued · ${finished.length} finished in the last day` : 'Loading…'}
          </span>
        </div>
        {error && <div className="banner banner-error">{error}</div>}
        <section className="agent-group" aria-label="Working now">
          <h2>Working now</h2>
          {agents && working.length === 0 && <div className="muted agent-empty">No Claude is working right now. Every run shows up here: research, builds, fixes, investigations, PR sessions and the orchestrator.</div>}
          {machines.length === 0
            ? working.map((agent) => <Working key={agent.id} agent={agent} />)
            : byMachine.map((group) => (
                <div className="agent-machine" key={group.id ?? 'other'}>
                  <div className="agent-machine-head">
                    <strong>{group.name}</strong>
                    <span className="muted">{group.agents.length === 0 ? 'nothing running' : `${group.agents.length} working`}</span>
                    <span className="muted agent-machine-usage">{usageText(loads.find((load) => load.id === group.id))}</span>
                  </div>
                  {group.agents.map((agent) => (
                    <Working key={agent.id} agent={agent} />
                  ))}
                </div>
              ))}
        </section>
        {finished.length > 0 && (
          <section className="agent-group" aria-label="Finished in the last day">
            <h2>Finished in the last day</h2>
            <div className="agent-list">
              {finished.map((agent) => {
                const pr = agent.prUrl ? prPage(agent.prUrl) : null
                return (
                  <div className={`wk-row agent-row${agent.needsYou && !agent.seen ? ' agent-row-you' : ''}`} key={agent.id}>
                    <span className={`agent-state agent-state-${agent.state}`}>{STATE_WORD[agent.state]}</span>
                    <span className="wk-row-title">
                      <strong>{agent.subject || agent.title}</strong>
                      <span className="muted"> · {agent.title}</span>
                      <span className={agent.state === 'failed' ? 'agent-failure' : 'muted agent-summary'} title={agent.failure || agent.summary}>
                        {agent.failure || agent.summary}
                      </span>
                    </span>
                    <a className="hub-code" href={projectLink(agent.ticket)} onClick={follow(projectLink(agent.ticket))}>
                      {agent.ticket}
                    </a>
                    <span className="muted wk-row-when">{agent.finishedAt ? timeAgo(agent.finishedAt) : ''}</span>
                    {(agent.state === 'failed' || agent.state === 'stopped') && (
                      <ActionButton
                        className="btn btn-sm"
                        disabled={busy !== null}
                        onClick={() => retry(agent.id)}
                        title={agent.hasSession ? 'Runs it again with Opus 5.5 in the same Claude session, continuing from where it stopped' : 'Runs it again with Opus 5.5'}
                      >
                        {busy === agent.id ? 'Retrying…' : 'Retry'}
                      </ActionButton>
                    )}
                    {agent.hasSession && (
                      <a
                        className="btn btn-sm"
                        href={consoleLink(agent.id)}
                        onClick={(event) => {
                          if (!agent.seen) void markAgentSeen(agent.id)
                          follow(consoleLink(agent.id))(event)
                        }}
                      >
                        Console
                      </a>
                    )}
                    {pr && (
                      <a className="btn btn-sm" href={pr} onClick={follow(pr)}>
                        Open the PR
                      </a>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )}
      </main>
    </div>
  )
}

export const AgentConsolePage = ({ id }: { id: string }) => {
  const [agent, setAgent] = useState<AgentView | null>(null)
  const [transcript, setTranscript] = useState<Transcript | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const load = useCallback(async () => {
    try {
      const { jobs } = await fetchAgents()
      const found = jobs.find((job) => job.id === id) ?? null
      setAgent(found)
      if (found?.hasSession) setTranscript(await fetchAgentTranscript(id))
      setError(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }, [id])
  useEffect(() => {
    void markAgentSeen(id).catch(() => undefined)
  }, [id])
  useEffect(() => {
    document.title = 'Agent console — Software Factory'
  }, [])
  useTopic([...AGENT_TOPICS, 'activity'], load, { downMs: CHECK_EVERY_MS })
  const items = useMemo(() => toConsoleItems(transcript?.entries ?? []), [transcript])
  useEffect(() => void end.current?.scrollIntoView({ block: 'end' }), [items.length])
  const working = agent?.state === 'running' || agent?.state === 'queued'
  const btw = useBtw({ kind: 'job', id })
  const send = async () => {
    const text = draft.trim()
    const question = btwQuestion(text)
    if (question !== null) {
      if (question && (await btw.ask(question))) setDraft('')
      return
    }
    if (!text || working) return
    setSending(true)
    try {
      await messageAgent(id, text)
      setDraft('')
      await load()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
    setSending(false)
  }
  const retry = async () => {
    try {
      await retryAgent(id)
      await load()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }
  return (
    <div className="app">
      <HubTopBar crumbs={[{ label: 'Agents at work', href: '?agents=1' }, { label: 'Console' }]} />
      <Drawer current={{}} />
      <main className="hub-page wk-page agent-console">
        <div className="hub-head">
          <h1>{agent ? agent.subject || agent.title : 'Console'}</h1>
          <span className="muted">{agent ? `${agent.title} · ${agent.ticket} · ${STATE_WORD[agent.state]} · Opus 5.5` : 'Only jobs from the last day are shown here.'}</span>
        </div>
        {error && <div className="banner banner-error">{error}</div>}
        {agent?.steps && <StepTrack steps={agent.steps} />}
        {agent?.failure && (
          <div className="banner banner-error agent-failed">
            <span>It failed: {agent.failure}</span>
            <ActionButton className="btn btn-primary" onClick={() => retry()}>
              Retry
            </ActionButton>
          </div>
        )}
        <section className="agent-transcript claude-chat" aria-label="Claude session">
          {transcript?.missing && <div className="muted">The session file is not on the machine yet.</div>}
          {items.map((item, index) =>
            item.type === 'tools' ? (
              <div className="agent-tools" key={index}>
                {item.lines.slice(-6).map((line, position) => (
                  <div key={position} title={line}>
                    {plainTool(line)}
                  </div>
                ))}
                {item.lines.length > 6 && <div className="muted">and {item.lines.length - 6} earlier tool calls</div>}
              </div>
            ) : item.type === 'user' ? (
              <div className="agent-msg agent-msg-me" key={index}>
                <div className="muted agent-msg-who">{item.label ?? 'Prompt'} · {timeAgo(item.at)}</div>
                <ClaudeText text={item.folded ? (item.gist ?? item.text.slice(0, 400)) : item.text} />
              </div>
            ) : (
              <div className="agent-msg" key={index}>
                <div className="muted agent-msg-who">{item.type === 'note' ? item.label : 'Claude'} · {timeAgo(item.at)}</div>
                <ClaudeAnswer text={item.text} />
              </div>
            ),
          )}
          <div ref={end} />
        </section>
        <BtwPanel btw={btw} />
        <BtwHint draft={draft} />
        <form
          className="agent-compose"
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
        >
          <textarea
            className={isBtw(draft) ? 'wk-editor btw-mode' : 'wk-editor'}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && event.metaKey) {
                event.preventDefault()
                void send()
              }
            }}
            placeholder={working ? 'Claude is working. Start with /btw to ask a copy of it on the side now.' : 'Message this Claude session (⌘↵ to send). It continues where it stopped, with Opus 5.5. /btw asks a copy on the side.'}
            disabled={!agent?.hasSession}
            aria-label="Message the Claude session"
          />
          <ActionButton className="btn btn-primary" disabled={(working && !isBtw(draft)) || sending || !draft.trim() || !agent?.hasSession} onClick={() => send()}>
            {sending ? 'Sending…' : isBtw(draft) ? (btw.running ? 'A /btw is answering…' : 'Ask /btw') : 'Send'}
          </ActionButton>
        </form>
      </main>
    </div>
  )
}
