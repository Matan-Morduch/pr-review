import { useCallback, useEffect, useState } from 'react'
import { fetchAutomation, pollAutomation, saveAutomationSettings } from '../api'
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
              {view.bugs.map((bug) => (
                <a className="automation-row" key={bug.id} href={bug.url} target="_blank" rel="noreferrer">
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
