import { useEffect, useState } from 'react'
import { type AgentView, fetchAgents } from '../api'
import { Drawer, HubTopBar } from '../hub/Chrome'
import { projectLink } from '../hub/hub'
import { StepTrack } from '../hub/StepTrack'
import { formatDuration, useElapsed } from '../lib/duration'
import { openPage } from '../lib/pageHistory'
import { timeAgo } from '../lib/time'
import './work.css'

const CHECK_EVERY_MS = 5000

const prPage = (prUrl: string): string | null => {
  const found = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(prUrl)
  return found ? `?pr=${encodeURIComponent(`${found[1]}#${found[2]}`)}` : null
}

const follow = (href: string) => (event: { preventDefault: () => void }) => {
  event.preventDefault()
  openPage(href)
}

const Working = ({ agent }: { agent: AgentView }) => {
  const elapsed = useElapsed(agent.startedAt)
  const pr = agent.prUrl ? prPage(agent.prUrl) : null
  return (
    <article className="agent-card">
      <div className="agent-head">
        <span className="agent-live" aria-hidden="true">
          <span className="spinner" />
        </span>
        <div className="agent-what">
          <strong>{agent.subject || agent.title}</strong>
          <span className="muted">
            {agent.title} · <a href={projectLink(agent.ticket)} onClick={follow(projectLink(agent.ticket))} className="hub-code">{agent.ticket}</a> · {agent.state === 'queued' ? `queued ${timeAgo(agent.createdAt)}` : `working for ${formatDuration(elapsed)}`}
          </span>
        </div>
        {pr && (
          <a className="btn" href={pr} onClick={follow(pr)}>
            Open the PR
          </a>
        )}
      </div>
      {agent.steps && <StepTrack steps={agent.steps} />}
      {agent.activity && (
        <div className="agent-activity" title="The last thing Claude did">
          {agent.activity}
        </div>
      )}
    </article>
  )
}

const STATE_WORD: Record<AgentView['state'], string> = { queued: 'Queued', running: 'Working', done: 'Done', failed: 'Failed', stopped: 'Stopped' }

export const AgentsPage = () => {
  const [agents, setAgents] = useState<AgentView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    document.title = 'Agents at work — PR Review'
    const load = () =>
      fetchAgents().then(
        (answer) => (setAgents(answer.jobs), setError(null)),
        (failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)),
      )
    void load()
    const timer = window.setInterval(() => document.visibilityState === 'visible' && void load(), CHECK_EVERY_MS)
    return () => window.clearInterval(timer)
  }, [])
  const working = (agents ?? []).filter((agent) => agent.state === 'running' || agent.state === 'queued')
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
          {agents && working.length === 0 && <div className="muted agent-empty">No agent is working. Research, builds and fixes you start show up here with their steps.</div>}
          {working.map((agent) => (
            <Working key={agent.id} agent={agent} />
          ))}
        </section>
        {finished.length > 0 && (
          <section className="agent-group" aria-label="Finished in the last day">
            <h2>Finished in the last day</h2>
            <div className="agent-list">
              {finished.map((agent) => {
                const pr = agent.prUrl ? prPage(agent.prUrl) : null
                return (
                  <div className="wk-row agent-row" key={agent.id}>
                    <span className={`agent-state agent-state-${agent.state}`}>{STATE_WORD[agent.state]}</span>
                    <span className="wk-row-title">
                      <strong>{agent.subject || agent.title}</strong>
                      <span className="muted"> · {agent.summary || agent.title}</span>
                    </span>
                    <a className="hub-code" href={projectLink(agent.ticket)} onClick={follow(projectLink(agent.ticket))}>
                      {agent.ticket}
                    </a>
                    <span className="muted wk-row-when">{agent.finishedAt ? timeAgo(agent.finishedAt) : ''}</span>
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
