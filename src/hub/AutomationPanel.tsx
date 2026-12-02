import { useCallback, useEffect, useState } from 'react'
import { dismissAutomationNotice, fetchAutomation, fetchJobs, type JobView, pollAutomation, requestJob, saveAutomationSettings, stopJob } from '../api'
import { ClaudeText } from '../components/Markdown'
import { JOB_TITLE, type JobRequest } from './jobs'
import { timeAgo } from '../lib/time'
import { type AutomationView, openBugs, type ProjectSettings } from './automation'

const OPEN_KEY = 'pr-review.automation-open'

const readOpen = (ticket: string) => {
  try {
    return ((JSON.parse(window.localStorage.getItem(OPEN_KEY) ?? '{}') as Record<string, string>) ?? {})[ticket] !== 'closed'
  } catch {
    return true
  }
}

const writeOpen = (ticket: string, open: boolean) => {
  try {
    const { [ticket]: _dropped, ...rest } = (JSON.parse(window.localStorage.getItem(OPEN_KEY) ?? '{}') as Record<string, string>) ?? {}
    window.localStorage.setItem(OPEN_KEY, JSON.stringify(open ? rest : { ...rest, [ticket]: 'closed' }))
  } catch {
    return
  }
}

const REFRESH_MS = 60_000

const ROLLOUT_TEXT = { waiting: 'waiting for demo', 'on-demo': 'on demo', blocked: 'could not check', 'gave-up': 'stopped checking' } as const

export const AutomationPanel = ({ ticket }: { ticket: string }) => {
  const [view, setView] = useState<AutomationView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpenState] = useState(() => readOpen(ticket))
  const [checking, setChecking] = useState(false)
  const [draft, setDraft] = useState<ProjectSettings | null>(null)
  const [jobs, setJobs] = useState<JobView[]>([])
  const loadJobs = useCallback(() => {
    fetchJobs(ticket)
      .then((answer) => setJobs(answer.jobs))
      .catch(() => undefined)
  }, [ticket])
  const busy = jobs.some((job) => job.state === 'queued' || job.state === 'running')
  useEffect(() => {
    loadJobs()
    const timer = window.setInterval(() => document.visibilityState === 'visible' && loadJobs(), busy ? 8000 : REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [loadJobs, busy])
  const ask = (job: JobRequest) =>
    void requestJob(ticket, job)
      .then((answer) => {
        setJobs(answer.jobs)
        setError(null)
      })
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  const asked = (kind: string, subject: string) => jobs.some((job) => job.kind === kind && job.subject === subject && (job.state === 'queued' || job.state === 'running'))
  const act = useCallback(async (work: () => Promise<AutomationView>) => {
    try {
      setView(await work())
      setError(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }, [])
  useEffect(() => {
    void act(() => fetchAutomation(ticket))
    const timer = window.setInterval(() => document.visibilityState === 'visible' && void act(() => fetchAutomation(ticket)), REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [ticket, act])
  const setOpen = (next: boolean) => {
    setOpenState(next)
    writeOpen(ticket, next)
  }
  const settings = draft ?? view?.settings ?? null
  const changed = draft !== null && view !== null && JSON.stringify(draft) !== JSON.stringify(view.settings)
  const save = (next: ProjectSettings) => void act(() => saveAutomationSettings(ticket, next)).then(() => setDraft(null))
  const stillOpen = view ? openBugs(view.bugs) : []
  const fresh = stillOpen.filter((bug) => bug.isNew).length
  return (
    <section className="orchestrator" aria-label="Bugs and automation">
      <div className="orchestrator-head">
        <button className="link-button orchestrator-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? '▾' : '▸'} Bugs and automation
        </button>
        <span className="muted">
          {view ? `${stillOpen.length} open bug ticket${stillOpen.length === 1 ? '' : 's'}${fresh > 0 ? `, ${fresh} new` : ''}` : ''}
          {view?.lastPollAt ? ` · Linear checked ${timeAgo(view.lastPollAt)}, every 30 minutes` : ''}
          {view && !view.settings.auto ? ' · automatic actions off' : ''}
        </span>
        <span className="file-spacer" />
        {open && (
          <button
            className="btn"
            disabled={checking}
            onClick={() => {
              setChecking(true)
              void act(() => pollAutomation(ticket)).finally(() => setChecking(false))
            }}
          >
            {checking ? 'Checking…' : 'Check Linear now'}
          </button>
        )}
      </div>
      {open && (
        <>
          {error && <div className="banner banner-error">{error}</div>}
          {view?.pollError && <div className="banner">Could not read the tickets: {view.pollError}</div>}
          {view && view.bugs.length === 0 && !view.pollError && (
            <p className="muted orchestrator-empty">No bug tickets under {ticket}. A sub-ticket (or its sub-ticket) with a "bug" label in Linear shows up here.</p>
          )}
          {view && view.bugs.length > 0 && (
            <div className="automation-list">
              {stillOpen.map((bug) => (
                <div className="automation-bug" key={bug.id}>
                  <a className="automation-row" href={bug.url} target="_blank" rel="noreferrer">
                    <span className="hub-code">{bug.id}</span>
                    <span className="automation-title">
                      {bug.isNew && <span className="hub-text-changed">new · </span>}
                      {bug.title}
                    </span>
                    <span className="muted">
                      {bug.state}
                      {bug.assignee ? ` · ${bug.assignee}` : ' · nobody assigned'}
                      {bug.creator ? ` · from ${bug.creator}` : ''}
                      {bug.prs.length > 0 ? ` · PR ${bug.prs.map((number) => `#${number}`).join(', ')}` : ' · no PR yet'}
                    </span>
                  </a>
                  {bug.prs.length === 0 && (
                    <span className="automation-actions">
                      <button className="btn" disabled={asked('investigate', bug.id)} onClick={() => ask({ kind: 'investigate', subject: bug.id, input: { bug: bug.id } })} title="Claude reads the ticket, reproduces it and says whether it is a backend or a frontend bug. Changes nothing.">
                        Investigate
                      </button>
                      <button className="btn" disabled={asked('fix', bug.id)} onClick={() => ask({ kind: 'fix', subject: bug.id, input: { bug: bug.id } })} title="Claude fixes it on a new branch and opens a draft pull request for you to review.">
                        Fix
                      </button>
                    </span>
                  )}
                </div>
              ))}
              {view.bugs.length > stillOpen.length && (
                <details className="automation-log">
                  <summary className="muted">{view.bugs.length - stillOpen.length} done or cancelled</summary>
                  {view.bugs
                    .filter((bug) => !stillOpen.includes(bug))
                    .map((bug) => (
                      <a className="automation-row" key={bug.id} href={bug.url} target="_blank" rel="noreferrer">
                        <span className="hub-code">{bug.id}</span>
                        <span className="automation-title">{bug.title}</span>
                        <span className="muted">
                          {bug.state}
                          {bug.prs.length > 0 ? ` · PR ${bug.prs.map((number) => `#${number}`).join(', ')}` : ''}
                        </span>
                      </a>
                    ))}
                </details>
              )}
            </div>
          )}
          <div className="automation-buttons">
            <button className="btn btn-primary" disabled={asked('devtest', ticket)} onClick={() => ask({ kind: 'devtest', subject: ticket, input: {} })} title="Claude writes a detailed dev test plan from the spec, puts it in a pull request, runs the tests on demo and reports bugs (split into backend and frontend) and questions for product.">
              Ready for dev testing
            </button>
            <button className="btn" disabled={!view?.settings.slackChannel || asked('spec-sync', ticket)} onClick={() => ask({ kind: 'spec-sync', subject: ticket, input: {} })} title={view?.settings.slackChannel ? 'Compares the spec with what was agreed in the Slack channel. Writes nothing.' : 'Set the Slack channel of this project first'}>
              Compare spec with Slack
            </button>
            <button className="btn" disabled={!view?.settings.slackChannel || asked('improvements', ticket)} onClick={() => ask({ kind: 'improvements', subject: ticket, input: {} })} title={view?.settings.slackChannel ? 'Collects improvement requests from the Slack channel. Writes nothing.' : 'Set the Slack channel of this project first'}>
              Improvement requests
            </button>
            <button className="btn" disabled={asked('done-report', ticket)} onClick={() => ask({ kind: 'done-report', subject: ticket, input: {} })} title="Lists the bugs and requests that are still open. Changes nothing.">
              What is still open
            </button>
          </div>
          {jobs.length > 0 && (
            <div className="automation-list">
              {[...jobs].reverse().map((job) => (
                <details className={job.needsYou ? 'automation-job automation-job-new' : 'automation-job'} key={job.id}>
                  <summary>
                    <span className="automation-job-title">
                      {(job.state === 'running' || job.state === 'queued') && <span className="spinner" />}
                      {JOB_TITLE[job.kind]}
                      {job.subject !== ticket && <span className="hub-code"> {job.subject}</span>}
                    </span>
                    <span className={job.state === 'failed' ? 'hub-text-changed' : 'muted'}>
                      {job.summary} · {job.by === 'app' ? 'started by the app' : 'started by you'} · {timeAgo(job.finishedAt ?? job.startedAt ?? job.createdAt)}
                    </span>
                  </summary>
                  <div className="automation-job-body">
                    <div className="automation-buttons">
                      {(job.state === 'running' || job.state === 'queued') && (
                        <button className="btn" onClick={() => void stopJob(ticket, job.id).then((answer) => setJobs(answer.jobs))}>
                          {job.state === 'queued' ? 'Remove' : 'Stop'}
                        </button>
                      )}
                      {job.next.map((next) => (
                        <button className="btn btn-primary" key={`${next.kind}:${next.subject}`} disabled={asked(next.kind, next.subject)} onClick={() => ask(next)}>
                          {JOB_TITLE[next.kind]}: {next.subject}
                        </button>
                      ))}
                      {job.needsYou && (
                        <button className="btn" onClick={() => void dismissAutomationNotice(`job:${job.id}`).then(loadJobs)}>
                          Seen
                        </button>
                      )}
                    </div>
                    {job.answer ? <ClaudeText text={job.answer} /> : <span className="muted">No answer yet.</span>}
                  </div>
                </details>
              ))}
            </div>
          )}
          {view && view.rollouts.length > 0 && (
            <div className="automation-list">
              {view.rollouts.map((rollout) => (
                <a className="automation-row" key={rollout.id} href={`?pr=${encodeURIComponent(rollout.id)}`}>
                  <span className="hub-code">#{rollout.number}</span>
                  <span className="automation-title">{rollout.title}</span>
                  <span className={rollout.state === 'on-demo' ? 'hub-text-approved' : rollout.state === 'waiting' ? 'muted' : 'hub-text-changed'}>
                    {ROLLOUT_TEXT[rollout.state]}
                    {rollout.note ? ` · ${rollout.note}` : ''}
                    {rollout.lastCheckAt ? ` · checked ${timeAgo(rollout.lastCheckAt)}` : ''}
                  </span>
                </a>
              ))}
            </div>
          )}
          {settings && (
            <div className="automation-settings">
              <label>
                <span className="muted">Fullstack developer for frontend bugs</span>
                <input value={settings.fullstack ?? ''} onChange={(event) => setDraft({ ...settings, fullstack: event.target.value || null })} placeholder="Name as in Linear" spellCheck={false} />
              </label>
              <label>
                <span className="muted">Slack channel of this project</span>
                <input value={settings.slackChannel ?? ''} onChange={(event) => setDraft({ ...settings, slackChannel: event.target.value || null })} placeholder="#channel-name" spellCheck={false} />
              </label>
              <label className="automation-switch" title="When on, the app acts by itself for this project: it watches a merged bug fix until it is on demo (one small Claude run per check), and hands the orchestrator's messages to PR sessions without your click.">
                <input className="switch" type="checkbox" role="switch" checked={settings.auto} onChange={() => save({ ...settings, auto: !settings.auto })} />
                <span>Automatic actions</span>
              </label>
              {changed && (
                <button className="btn btn-primary" onClick={() => draft && save(draft)}>
                  Save
                </button>
              )}
            </div>
          )}
          {view && view.log.length > 0 && (
            <details className="automation-log">
              <summary className="muted">Activity ({view.log.length})</summary>
              {[...view.log].reverse().map((entry, position) => (
                <div className="automation-log-row" key={position}>
                  <span className="muted">{timeAgo(entry.at)}</span>
                  {entry.url ? (
                    <a href={entry.url} target="_blank" rel="noreferrer">
                      {entry.text}
                    </a>
                  ) : (
                    <span>{entry.text}</span>
                  )}
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </section>
  )
}
