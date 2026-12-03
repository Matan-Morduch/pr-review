import { useCallback, useEffect, useState } from 'react'
import { dismissAutomationNotice, saveBugHold, fetchAutomation, fetchJobs, fetchPeople, fetchSlackChannels, type JobView, loadSlackChannels, pollAutomation, requestJob, saveAutomationSettings, stopJob } from '../api'
import { ClaudeText } from '../components/Markdown'
import { prefetchBug } from './bugDetail'
import { BugSheet } from './BugSheet'
import { JOB_TITLE, type JobRequest, readableAnswer } from './jobs'
import { timeAgo } from '../lib/time'
import { type AutomationView, attentionOf, BUG_STEPS, demoProgress, type BugCard, bugCard, jobsOfBug, openBugs, type ProjectSettings, type PrStates, WORKING_TEXT } from './automation'
import type { HubPr, TeamPr } from './hub'
import type { SlackChannelsView } from './slackChannels'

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

const ROLLOUT_TEXT = {
  waiting: 'waiting for demo',
  'on-demo': 'on demo',
  blocked: 'could not check',
  'gave-up': 'stopped checking',
} as const

type OpenBug = AutomationView['bugs'][number]
type Card = BugCard<OpenBug, JobView>

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

interface Step {
  request: JobRequest
  label: string
  hint: string
  primary?: boolean
  blocked?: string
}

const stepsOf = (card: Card, fullstack: string | null, hold: string | null = null): Step[] => {
  const bug = card.bug.id
  const summary = text(card.finding?.result?.summary)
  const investigate: Step = {
    request: { kind: 'investigate', subject: bug, input: { bug } },
    label: card.finding ? 'Investigate again' : 'Investigate',
    hint: 'Claude reads the ticket, reproduces it and says whether it is a backend or a frontend bug. Changes nothing.',
  }
  const fix: Step = {
    request: {
      kind: 'fix',
      subject: bug,
      input: summary ? { bug, context: summary } : { bug },
    },
    label: 'Fix',
    hint: 'Claude fixes it on a new branch and opens a draft pull request for you to review.',
  }
  const handover: Step = {
    request: { kind: 'handover', subject: bug, input: { bug, summary } },
    label: 'Hand over',
    hint: `Assigns the ticket to ${fullstack ?? 'the fullstack developer'} in Linear and sends them a Slack message.`,
    blocked: fullstack ? undefined : 'Choose the fullstack developer of this project first (below)',
  }
  if (card.step === 'new') return [investigate, fix]
  if (card.step === 'investigated') {
    const area = card.finding?.result?.area
    if (area === 'backend') return [{ ...fix, primary: true }, investigate]
    if (area === 'frontend') return [{ ...handover, primary: true }, fix]
    return [investigate, fix]
  }
  if (card.step === 'demo') {
    const pr = card.mergedPrs.at(-1)
    return pr === undefined || (card.last?.kind === 'verify' && card.last.result?.fixed === true && Array.isArray(card.last.result.moved) && card.last.result.moved.length > 0)
      ? []
      : [
          {
            request: {
              kind: 'verify',
              subject: `#${pr}`,
              input: hold ? { bugs: bug, pr: String(pr), hold } : { bugs: bug, pr: String(pr) },
            },
            label: 'Check on demo',
            hint: 'Claude follows the steps of the ticket on demo, then moves the ticket in Linear when the bug is gone.',
          },
        ]
  }
  return []
}

export const AutomationPanel = ({ ticket, prs, teamPrs }: { ticket: string; prs: HubPr[]; teamPrs: TeamPr[] }) => {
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
    const timer = window.setInterval(() => document.visibilityState === 'visible' && loadJobs(), busy ? 4000 : REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [loadJobs, busy])
  const [pending, setPending] = useState<string[]>([])
  const [holdDraft, setHoldDraft] = useState<string | null>(null)
  const [enlarged, setEnlarged] = useState<string | null>(null)
  const ask = (job: JobRequest) => {
    const mark = `${job.kind}:${job.subject}`
    setPending((before) => [...before, mark])
    void requestJob(ticket, job)
      .then((answer) => {
        setJobs(answer.jobs)
        setError(null)
      })
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setPending((before) => before.filter((entry) => entry !== mark)))
  }
  const starting = (subject: string) => pending.find((entry) => entry.endsWith(`:${subject}`))?.split(':')[0] ?? null
  const asked = (kind: string, subject: string) => pending.includes(`${kind}:${subject}`) || jobs.some((job) => job.kind === kind && job.subject === subject && (job.state === 'queued' || job.state === 'running'))
  const [people, setPeople] = useState<string[]>([])
  const [channels, setChannels] = useState<SlackChannelsView | null>(null)
  useEffect(() => {
    if (!open) return
    fetchPeople()
      .then((answer) => setPeople(answer.people))
      .catch(() => undefined)
    fetchSlackChannels()
      .then(setChannels)
      .catch(() => undefined)
  }, [open])
  useEffect(() => {
    if (!channels?.loading) return
    const timer = window.setInterval(
      () =>
        void fetchSlackChannels()
          .then(setChannels)
          .catch(() => undefined),
      5000,
    )
    return () => window.clearInterval(timer)
  }, [channels?.loading])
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
  const prStates: PrStates = Object.fromEntries([...teamPrs, ...prs].map((pr) => [pr.number, pr.state]))
  const theirs = new Set(teamPrs.map((pr) => pr.number))
  const teamChips = (card: Card, short = false) =>
    teamPrs
      .filter((pr) => card.teamOpen.includes(pr.number) || card.teamMerged.includes(pr.number))
      .map((pr) => (
        <a key={pr.number} className="team-pr" href={pr.url} target="_blank" rel="noreferrer" title={`${pr.title}. A teammate's pull request, opens on GitHub.`} onClick={(event) => event.stopPropagation()}>
          {short ? `#${pr.number} (${pr.author}) ` : `#${pr.number} by ${pr.author}, ${pr.state === 'merged' ? 'merged' : 'open'} `}
        </a>
      ))
  const withHubPrs = (bug: OpenBug): OpenBug => ({ ...bug, prs: [...new Set([...bug.prs, ...prs.filter((pr) => pr.tickets.includes(bug.id)).map((pr) => pr.number)])] })
  const cards = stillOpen.map((bug) => bugCard(withHubPrs(bug), jobs, prStates, view?.holds[bug.id] ?? null, theirs))
  const rolloutOf = (card: Card) => view?.rollouts.find((entry) => card.mergedPrs.includes(entry.number)) ?? null
  const needOf = (card: Card) => (view ? attentionOf(card, view.settings.auto, view.settings.fullstack, card.last?.needsYou === true) : null)
  const needing = cards.filter((card) => needOf(card) !== null).length
  const onCards = new Set((view?.bugs ?? []).flatMap((bug) => jobsOfBug(bug.id, jobs)).map((job) => job.id))
  const projectJobs = jobs.filter((job) => !onCards.has(job.id))
  const prLink = (number: number) => {
    const known = prs.find((pr) => pr.number === number)
    const repo = known?.repo ?? prs[0]?.repo ?? null
    return repo ? `?pr=${encodeURIComponent(`${repo}#${number}`)}` : null
  }
  const openPrButton = (card: Card) => {
    const link = card.step === 'review' && card.openPrs.length > 0 ? prLink(card.openPrs[card.openPrs.length - 1]) : null
    return link ? (
      <a className="btn btn-primary" href={link} title="Open this pull request in the app, with the Claude session that wrote the fix">
        Open the PR
      </a>
    ) : null
  }
  return (
    <section className="orchestrator" aria-label="Bugs and automation">
      <div className="orchestrator-head">
        <button className="link-button orchestrator-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? '▾' : '▸'} Bugs and automation
        </button>
        <span className="muted">
          {view ? `${stillOpen.length} open bug ticket${stillOpen.length === 1 ? '' : 's'}${fresh > 0 ? `, ${fresh} new` : ''}` : ''}
          {needing > 0 && <span className="bug-need"> {needing} need you</span>}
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
          {view && view.bugs.length === 0 && !view.pollError && <p className="muted orchestrator-empty">No bug tickets under {ticket}. A sub-ticket (or its sub-ticket) with a "bug" label in Linear shows up here.</p>}
          {view &&
            cards
              .filter((card) => card.bug.id === enlarged)
              .map((card) => {
                const { bug } = card
                const idle = card.working === null && starting(bug.id) === null
                const need = needOf(card)
                const shownPrs = [...card.openPrs, ...card.mergedPrs]
                return (
                  <BugSheet
                    key={bug.id}
                    id={bug.id}
                    project={ticket}
                    title={bug.title}
                    jobs={jobs}
                    onClose={() => setEnlarged(null)}
                    onSeen={(job) => void dismissAutomationNotice(`job:${job.id}`).then(loadJobs)}
                    status={
                      <>
                        <div className="sheet-status-line">
                          <strong>{BUG_STEPS.find((step) => step.step === card.step)?.title}</strong>
                          {need && idle && <span className="bug-need">Needs you: {need}</span>}
                          {shownPrs.map((number) => {
                            const link = prLink(number)
                            return link ? (
                              <a key={number} href={link}>
                                #{number}
                              </a>
                            ) : (
                              <span key={number}>#{number}</span>
                            )
                          })}
                          {teamChips(card)}
                        </div>
                        {card.mergedPrs.length > 0 && card.openPrs.length === 0 && (
                          <ol className="progress">
                            {demoProgress(rolloutOf(card), jobsOfBug(bug.id, jobs).findLast((job) => job.kind === 'verify') ?? null, bug.state, view.holds[bug.id] ?? null).map((step) => (
                              <li className={`progress-step progress-${step.state}`} key={step.title}>
                                <span className="progress-mark" aria-hidden="true">
                                  {step.state === 'now' ? <span className="spinner" /> : step.state === 'done' ? '✓' : step.state === 'problem' ? '!' : ''}
                                </span>
                                <span>
                                  <strong>{step.title}</strong>
                                  {step.title === 'Merged' && rolloutOf(card) ? <span className="muted"> {timeAgo(rolloutOf(card)?.mergedAt ?? '')}</span> : null}
                                  {step.state === 'now' && step.title === 'Reaches demo' && rolloutOf(card)?.lastCheckAt ? <span className="muted"> · checked {timeAgo(rolloutOf(card)?.lastCheckAt ?? '')}, the app checks again every 10 minutes</span> : null}
                                  {step.note && <span className="progress-note">{step.note}</span>}
                                </span>
                              </li>
                            ))}
                          </ol>
                        )}
                        {card.working && (
                          <div className="bug-card-working">
                            <span className="spinner" />
                            <span>
                              {WORKING_TEXT[card.working.kind] ?? JOB_TITLE[card.working.kind]}…{' '}
                              <span className="muted">{card.working.state === 'queued' ? 'waiting for its turn' : `started ${timeAgo(card.working.startedAt ?? card.working.createdAt)}`}</span>
                            </span>
                          </div>
                        )}
                        {view.holds[bug.id] ? (
                          <div className="hold-line">
                            <span>
                              <strong>Another part is still open:</strong> {view.holds[bug.id]}
                            </span>
                            <button className="btn" onClick={() => void act(() => saveBugHold(ticket, bug.id, null))} title="Ends the hold. Check on demo again afterwards; the ticket moves when that check passes.">
                              The other part is done
                            </button>
                          </div>
                        ) : holdDraft === null ? (
                          <button className="link-button hold-start" onClick={() => setHoldDraft('')} title="For a bug with more than one part, for example a backend fix by you and a frontend fix by a teammate. While it is set, the dev test checks only your part, the ticket is not moved and no new fix starts.">
                            Another part of this bug is still open…
                          </button>
                        ) : (
                          <div className="hold-line">
                            <input autoFocus value={holdDraft} onChange={(event) => setHoldDraft(event.target.value)} placeholder="What is still open and who does it, for example: the frontend part, by Meital" maxLength={120} spellCheck={false} />
                            <button className="btn btn-primary" disabled={holdDraft.trim() === ''} onClick={() => void act(() => saveBugHold(ticket, bug.id, holdDraft.trim())).then(() => setHoldDraft(null))}>
                              Save
                            </button>
                            <button className="btn" onClick={() => setHoldDraft(null)}>
                              Cancel
                            </button>
                          </div>
                        )}
                        {idle && (stepsOf(card, view.settings.fullstack, view.holds[card.bug.id] ?? null).length > 0 || openPrButton(card)) && (
                          <div className="bug-card-actions">
                            {openPrButton(card)}
                            {stepsOf(card, view.settings.fullstack, view.holds[card.bug.id] ?? null).map((step) => (
                              <button className={step.primary ? 'btn btn-primary' : 'btn'} key={step.label} disabled={step.blocked !== undefined} title={step.blocked ?? step.hint} onClick={() => ask(step.request)}>
                                {step.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    }
                  />
                )
              })}
          {view && view.bugs.length > 0 && (
            <div className="automation-list">
              <div className="bug-board">
                {BUG_STEPS.map((column) => {
                  const inColumn = cards.filter((card) => card.step === column.step).sort((left, right) => Number(needOf(right) !== null) - Number(needOf(left) !== null))
                  return (
                    <div className="bug-column" key={column.step}>
                      <div className="bug-column-head" title={column.hint}>
                        {column.title} <span className="muted">{inColumn.length}</span>
                      </div>
                      <div className="bug-column-cards">
                        {inColumn.map((card) => {
                          const { bug } = card
                          const beginning = card.working ? null : (starting(bug.id) ?? card.mergedPrs.map((number) => starting(`#${number}`)).find(Boolean) ?? null)
                          const idle = card.working === null && beginning === null
                          const rollout = view.rollouts.find((entry) => card.mergedPrs.includes(entry.number))
                          return (
                            <div
                              className={needOf(card) && idle ? 'bug-card bug-card-new' : 'bug-card'}
                              key={bug.id}
                              role="button"
                              tabIndex={0}
                              title="Open this bug full size"
                              onMouseEnter={() => prefetchBug(bug.id)}
                              onClick={(event) => (event.target as HTMLElement).closest('button, a') === null && setEnlarged(bug.id)}
                              onKeyDown={(event) => event.key === 'Enter' && event.target === event.currentTarget && setEnlarged(bug.id)}
                            >
                              <div className="bug-card-head">
                                <a className="hub-code" href={bug.url} target="_blank" rel="noreferrer">
                                  {bug.id}
                                </a>
                                {bug.isNew && <span className="hub-text-changed">new</span>}
                                <span className="muted">{bug.state}</span>
                              </div>
                              {needOf(card) && idle && <div className="bug-need">Needs you: {needOf(card)}</div>}
                              <div className="bug-card-title">{bug.title}</div>
                              <div className="muted bug-card-meta">
                                {bug.assignee ?? 'nobody assigned'}
                                {bug.creator ? ` · from ${bug.creator}` : ''}
                              </div>
                              {[...card.openPrs, ...card.mergedPrs, ...card.teamOpen, ...card.teamMerged].length > 0 && (
                                <div className="bug-card-meta">
                                  {[...card.openPrs, ...card.mergedPrs].map((number) => {
                                    const link = prLink(number)
                                    return link ? (
                                      <a key={number} href={link}>
                                        #{number}{' '}
                                      </a>
                                    ) : (
                                      <span key={number}>#{number} </span>
                                    )
                                  })}
                                  {teamChips(card, true)}
                                  {rollout && <span className="muted">· {ROLLOUT_TEXT[rollout.state]}</span>}
                                </div>
                              )}
                              {card.working && (
                                <div className="bug-card-working">
                                  <span className="spinner" />
                                  <span>
                                    {WORKING_TEXT[card.working.kind] ?? JOB_TITLE[card.working.kind]}…{' '}
                                    <span className="muted">{card.working.state === 'queued' ? 'waiting for its turn' : `started ${timeAgo(card.working.startedAt ?? card.working.createdAt)}`}</span>
                                  </span>
                                  <button className="link-button" onClick={() => card.working && void stopJob(ticket, card.working.id).then((answer) => setJobs(answer.jobs))}>
                                    {card.working.state === 'queued' ? 'Remove' : 'Stop'}
                                  </button>
                                </div>
                              )}
                              {beginning && (
                                <div className="bug-card-working">
                                  <span className="spinner" />
                                  <span>{WORKING_TEXT[beginning] ?? 'Starting'}…</span>
                                </div>
                              )}
                              {idle && card.last && (
                                <div className={card.last.state === 'failed' ? 'bug-card-result hub-text-changed' : 'bug-card-result'}>
                                  <span className="muted">
                                    {JOB_TITLE[card.last.kind]}, {timeAgo(card.last.finishedAt ?? card.last.createdAt)}:{' '}
                                  </span>
                                  {card.last.summary}
                                </div>
                              )}
                              {idle && (stepsOf(card, view.settings.fullstack, view.holds[card.bug.id] ?? null).length > 0 || openPrButton(card)) && (
                                <div className="bug-card-actions">
                                  {openPrButton(card)}
                                  {stepsOf(card, view.settings.fullstack, view.holds[card.bug.id] ?? null).map((step) => (
                                    <button className={step.primary ? 'btn btn-primary' : 'btn'} key={step.label} disabled={step.blocked !== undefined} title={step.blocked ?? step.hint} onClick={() => ask(step.request)}>
                                      {step.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                      {inColumn.length === 0 && <div className="bug-column-empty muted">nothing here</div>}
                    </div>
                  )
                })}
              </div>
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
            <button
              className="btn btn-primary"
              disabled={asked('devtest', ticket)}
              onClick={() => ask({ kind: 'devtest', subject: ticket, input: {} })}
              title="Claude writes a detailed dev test plan from the spec, puts it in a pull request, runs the tests on demo and reports bugs (split into backend and frontend) and questions for product."
            >
              {asked('devtest', ticket) && <span className="spinner" />}
              Ready for dev testing
            </button>
            <button
              className="btn"
              disabled={!view?.settings.slackChannel || asked('spec-sync', ticket)}
              onClick={() => ask({ kind: 'spec-sync', subject: ticket, input: {} })}
              title={view?.settings.slackChannel ? 'Compares the spec with what was agreed in the Slack channel. Writes nothing.' : 'Set the Slack channel of this project first'}
            >
              {asked('spec-sync', ticket) && <span className="spinner" />}
              Compare spec with Slack
            </button>
            <button
              className="btn"
              disabled={!view?.settings.slackChannel || asked('improvements', ticket)}
              onClick={() => ask({ kind: 'improvements', subject: ticket, input: {} })}
              title={view?.settings.slackChannel ? 'Collects improvement requests from the Slack channel. Writes nothing.' : 'Set the Slack channel of this project first'}
            >
              {asked('improvements', ticket) && <span className="spinner" />}
              Improvement requests
            </button>
            <button
              className="btn"
              disabled={asked('monitor', ticket)}
              onClick={() => ask({ kind: 'monitor', subject: ticket, input: {} })}
              title="Claude checks in production whether the feature is live, used and free of errors. Reads only. Runs by itself every morning for three weeks once the ticket is Done and automatic actions are on."
            >
              {asked('monitor', ticket) && <span className="spinner" />}
              Check production
            </button>
            <button className="btn" disabled={asked('done-report', ticket)} onClick={() => ask({ kind: 'done-report', subject: ticket, input: {} })} title="Lists the bugs and requests that are still open. Changes nothing.">
              {asked('done-report', ticket) && <span className="spinner" />}
              What is still open
            </button>
          </div>
          {projectJobs.length > 0 && (
            <div className="automation-list">
              {[...projectJobs].reverse().map((job) => (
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
                    {job.answer ? <ClaudeText text={readableAnswer(job.answer)} /> : <span className="muted">No answer yet.</span>}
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
                {people.length > 0 ? (
                  <select
                    value={settings.fullstack ?? ''}
                    onChange={(event) =>
                      setDraft({
                        ...settings,
                        fullstack: event.target.value || null,
                      })
                    }
                  >
                    <option value="">nobody chosen</option>
                    {settings.fullstack && !people.includes(settings.fullstack) && <option value={settings.fullstack}>{settings.fullstack}</option>}
                    {people.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={settings.fullstack ?? ''}
                    onChange={(event) =>
                      setDraft({
                        ...settings,
                        fullstack: event.target.value || null,
                      })
                    }
                    placeholder="Name as in Linear"
                    spellCheck={false}
                  />
                )}
              </label>
              <label>
                <span className="muted">
                  Slack channel of this project
                  {channels?.loading ? ' · loading the list…' : channels && channels.channels.length > 0 ? ` · ${channels.channels.length} channels` : ''}
                </span>
                <span className="automation-channel">
                  <input
                    list={`slack-channels-${ticket}`}
                    value={settings.slackChannel ?? ''}
                    onChange={(event) =>
                      setDraft({
                        ...settings,
                        slackChannel: event.target.value || null,
                      })
                    }
                    placeholder={channels && channels.channels.length > 0 ? 'Type to search' : '#channel-name'}
                    spellCheck={false}
                  />
                  <datalist id={`slack-channels-${ticket}`}>
                    {(channels?.channels ?? []).map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                  <button
                    className="btn"
                    type="button"
                    disabled={channels?.loading === true}
                    title={
                      channels?.error ?? (channels?.loadedAt ? `Loaded ${timeAgo(channels.loadedAt)}. Claude reads the list from Slack; it takes about a minute.` : 'Claude reads the list of channels from Slack; it takes about a minute.')
                    }
                    onClick={() =>
                      void loadSlackChannels(ticket)
                        .then(setChannels)
                        .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
                    }
                  >
                    {channels?.loading && <span className="spinner" />}
                    {channels && channels.channels.length > 0 ? 'Reload list' : 'Load list'}
                  </button>
                </span>
                {channels?.error && !channels.loading && <span className="hub-text-changed">{channels.error}</span>}
              </label>
              <label
                className="automation-switch"
                title="When on, the app acts by itself for this project: it watches a merged bug fix until it is on demo (one small Claude run per check), and hands the orchestrator's messages to PR sessions without your click."
              >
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
