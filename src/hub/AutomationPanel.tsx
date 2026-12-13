import { useCallback, useEffect, useState } from 'react'
import { changeRollouts, dismissAutomationNotice, dismissDevtestBug, saveBugHold, fetchAutomation, fetchJobs, fetchPeople, fetchSlackChannels, type JobView, loadSlackChannels, pollAutomation, requestJob, saveAutomationSettings, stopJob } from '../api'
import { ActionButton } from '../components/ActionButton'
import { ClaudeText } from '../components/Markdown'
import { prefetchBug } from './bugDetail'
import { BugSheet } from './BugSheet'
import { BugPopup, DevtestReport } from './DevtestReport'
import { parseDevtest } from './devtest'
import { setUrlParams, useUrlParam } from '../lib/urlParam'
import { refreshHub } from './useHub'
import '../work/work.css'
import { ImprovementsList } from './ImprovementsList'
import { JOB_TITLE, type JobRequest, readableAnswer } from './jobs'
import { timeAgo } from '../lib/time'
import { type AutomationView, attentionOf, MAX_ROLLOUT_TRIES, rolloutTriesOf, waitsForRollout, BUG_STEPS, demoProgress, isEscalation, type BugCard, bugCard, jobsOfBug, openBugs, type ProjectSettings, type PrStates, type Rollout, WORKING_TEXT } from './automation'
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

type Board = 'bugs' | 'improvements'
const BOARD_KEY = 'pr-review.board'

const readBoard = (ticket: string): Board => {
  try {
    return (JSON.parse(window.localStorage.getItem(BOARD_KEY) ?? '{}') as Record<string, Board>)[ticket] === 'improvements' ? 'improvements' : 'bugs'
  } catch {
    return 'bugs'
  }
}

const writeBoard = (ticket: string, board: Board) => {
  try {
    window.localStorage.setItem(BOARD_KEY, JSON.stringify({ ...(JSON.parse(window.localStorage.getItem(BOARD_KEY) ?? '{}') as Record<string, Board>), [ticket]: board }))
  } catch {
    return
  }
}

const ROLLOUT_TEXT = {
  waiting: 'waiting for demo',
  'on-demo': 'on demo',
  blocked: 'could not check',
  'gave-up': 'not confirmed',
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

const ACTIONS: { kind: 'devtest' | 'spec-sync' | 'monitor' | 'done-report'; label: string; what: string; primary?: boolean; needsChannel?: boolean }[] = [
  { kind: 'devtest', label: 'Dev test the project', what: 'Writes the test cases from the spec and runs them on demo with Playwright. Each bug it finds gets its own buttons. No pull request.', primary: true },
  { kind: 'spec-sync', label: 'Compare spec with Slack', what: 'Finds where the spec and the channel disagree. Writes nothing.', needsChannel: true },
  { kind: 'monitor', label: 'Check production', what: 'Is the feature live, used and free of errors? Reads only.' },
  { kind: 'done-report', label: 'What is still open', what: 'Lists the open bugs and requests. Changes nothing.' },
]

const ROLLOUT_GROUPS: { title: string; caption: string; states: Rollout['state'][]; dot: 'live' | 'failed' | 'done'; folded: boolean }[] = [
  { title: 'waiting for demo', caption: '', states: ['waiting'], dot: 'live', folded: false },
  { title: 'not confirmed on demo', caption: 'a day after the merge the app still could not see them fully rolled out, so it stopped checking. They may well be there', states: ['blocked', 'gave-up'], dot: 'failed', folded: true },
  { title: 'on demo', caption: 'fully rolled out', states: ['on-demo'], dot: 'done', folded: true },
]

const RUNS_SHOWN = 5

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
  if (card.step === 'demo' || card.step === 'devtest') {
    const pr = card.mergedPrs.at(-1)
    const waiting = card.last?.kind === 'verify' && waitsForRollout(card.last) && rolloutTriesOf(card.last) < MAX_ROLLOUT_TRIES
    return pr === undefined || (card.last?.kind === 'verify' && card.last.result?.fixed === true && Array.isArray(card.last.result.moved) && card.last.result.moved.length > 0)
      ? []
      : [
          {
            request: {
              kind: 'verify',
              subject: `#${pr}`,
              input: hold ? { bugs: bug, pr: String(pr), hold } : { bugs: bug, pr: String(pr) },
            },
            label: waiting ? 'Try now, skip the wait' : card.step === 'devtest' ? 'Dev test this' : 'Dev test now',
            hint: waiting
              ? 'Starts the dev test right away instead of in a few minutes. If demo is still rolling out, it waits and tries again by itself.'
              : card.step === 'devtest' ? 'Claude dev tests this bug on demo with Playwright, then moves the ticket in Linear when the bug is gone.' : 'The app has not seen the fix fully on demo yet. Claude checks that first and stops when it is not there.',
            primary: card.step === 'devtest',
          },
        ]
  }
  return []
}

export const AutomationPanel = ({ ticket, prs, teamPrs, ticketStates = {} }: { ticket: string; prs: HubPr[]; teamPrs: TeamPr[]; ticketStates?: Record<string, string> }) => {
  const [view, setView] = useState<AutomationView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpenState] = useState(() => readOpen(ticket))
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
  const enlarged = useUrlParam('ticket')
  const setEnlarged = (bug: string | null) => setUrlParams({ ticket: bug, bug: null, improvement: null, orchestrator: null })
  const [allRuns, setAllRuns] = useState(false)
  const [board, setBoard] = useState<Board>(() => readBoard(ticket))
  const chooseBoard = (next: Board) => {
    setBoard(next)
    writeBoard(ticket, next)
  }
  const ask = (job: JobRequest) => {
    const mark = `${job.kind}:${job.subject}`
    setPending((before) => [...before, mark])
    return requestJob(ticket, job)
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
  const bugParam = useUrlParam('bug')
  const improvementParam = useUrlParam('improvement')
  useEffect(() => {
    if (enlarged === null) return
    setOpenState(true)
    setBoard('bugs')
  }, [enlarged])
  useEffect(() => {
    if (improvementParam === null) return
    setOpenState(true)
    setBoard('improvements')
  }, [improvementParam])
  const openBugAt = (jobId: string, index: number) => setUrlParams({ bug: `${jobId}.${index}`, improvement: null, orchestrator: null })
  const [bugJobId, bugIndex] = (bugParam ?? '').split('.')
  const bugJob = bugParam ? (jobs.find((job) => job.id === bugJobId) ?? null) : null
  const paramBug = bugJob ? (parseDevtest(bugJob.result)?.bugs[Number(bugIndex)] ?? null) : null
  const setOpen = (next: boolean) => {
    setOpenState(next)
    writeOpen(ticket, next)
  }
  const settings = draft ?? view?.settings ?? null
  const changed = draft !== null && view !== null && JSON.stringify(draft) !== JSON.stringify(view.settings)
  const save = (next: ProjectSettings) => act(() => saveAutomationSettings(ticket, next)).then(() => setDraft(null))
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
  const onDemoPrs = new Set((view?.rollouts ?? []).filter((rollout) => rollout.state === 'on-demo').map((rollout) => rollout.number))
  const cards = stillOpen.map((bug) => {
    const linked = withHubPrs(bug)
    return bugCard(linked, jobs, prStates, view?.holds[bug.id] ?? null, theirs, linked.prs.some((number) => onDemoPrs.has(number)))
  })
  const rolloutOf = (card: Card) => view?.rollouts.find((entry) => card.mergedPrs.includes(entry.number)) ?? null
  const needOf = (card: Card) => (view ? attentionOf(card, view.settings.auto, view.settings.fullstack, card.last?.needsYou === true) : null)
  const needing = cards.filter((card) => needOf(card) !== null).length
  const onCards = new Set((view?.bugs ?? []).flatMap((bug) => jobsOfBug(bug.id, jobs)).map((job) => job.id))
  const projectJobs = jobs.filter((job) => !onCards.has(job.id) && job.kind !== 'research' && job.kind !== 'build' && job.kind !== 'chat')
  const runsNewestFirst = [...projectJobs].reverse()
  const shownRuns = allRuns ? runsNewestFirst : runsNewestFirst.filter((job, position) => position < RUNS_SHOWN || job.needsYou || job.state === 'queued' || job.state === 'running')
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
          <ActionButton className="btn" busyText="Checking…" onClick={() => act(() => pollAutomation(ticket))}>
            Check Linear now
          </ActionButton>
        )}
      </div>
      {open && (
        <>
          {error && <div className="banner banner-error">{error}</div>}
          {view?.pollError && <div className="banner">Could not read the tickets: {view.pollError}</div>}
          {view && (
            <div className="wk-switch board-tabs" role="tablist" aria-label="Board">
              <button role="tab" aria-selected={board === 'bugs'} className={board === 'bugs' ? 'wk-switch-on' : ''} onClick={() => chooseBoard('bugs')}>
                Bugs <span className="muted">{stillOpen.length}</span>
              </button>
              <button role="tab" aria-selected={board === 'improvements'} className={board === 'improvements' ? 'wk-switch-on' : ''} onClick={() => chooseBoard('improvements')}>
                Improvements
              </button>
            </div>
          )}
          {board === 'improvements' && (
            <ImprovementsList
              ticket={ticket}
              ticketStates={ticketStates}
              jobs={jobs}
              channel={view?.settings.slackChannel ?? null}
              ask={ask}
              asked={asked}
              onStop={(id) => stopJob(ticket, id).then((answer) => setJobs(answer.jobs))}
              prStates={prStates}
              onDemoPrs={onDemoPrs}
              fullstack={view?.settings.fullstack ?? null}
              onDismissBug={(id, title) => dismissDevtestBug(ticket, id, title).then((answer) => setJobs(answer.jobs))}
              onOpenBug={openBugAt}
              onSync={() => Promise.all([refreshHub(true), act(() => fetchAutomation(ticket)), fetchJobs(ticket).then((answer) => setJobs(answer.jobs))])}
            />
          )}
          {board === 'bugs' && view && view.bugs.length === 0 && !view.pollError && <p className="muted orchestrator-empty">No bug tickets under {ticket}. A sub-ticket (or its sub-ticket) with a "bug" label in Linear shows up here.</p>}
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
                    onSeen={(job) => dismissAutomationNotice(`job:${job.id}`).then(loadJobs)}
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
                            {demoProgress(rolloutOf(card), jobsOfBug(bug.id, jobs).findLast((job) => job.kind === 'verify') ?? null, bug.state, view.holds[bug.id] ?? null, isEscalation(bug.labels) ? 'escalation' : bug.moveTo).map((step) => (
                              <li className={`progress-step progress-${step.state}`} key={step.title}>
                                <span className="progress-mark" aria-hidden="true">
                                  {step.state === 'now' ? <span className="spinner" /> : step.state === 'done' ? '✓' : step.state === 'problem' ? '!' : ''}
                                </span>
                                <span>
                                  <strong>{step.title}</strong>
                                  {step.title === 'Merged' && rolloutOf(card) ? <span className="muted"> {timeAgo(rolloutOf(card)?.mergedAt ?? '')}</span> : null}
                                  {step.state === 'now' && step.title === 'Reaches demo' && rolloutOf(card)?.lastCheckAt ? (
                                    <span className="muted"> · checked {timeAgo(rolloutOf(card)?.lastCheckAt ?? '')}, the app checks again every 10 minutes</span>
                                  ) : null}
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
                            <ActionButton className="btn" onClick={() => act(() => saveBugHold(ticket, bug.id, null))} title={`Ends the hold. ${view.settings.auto ? 'The app checks on demo again within a minute' : 'Check on demo again afterwards'}; the ticket moves when that check passes.`}>
                              The other part is done
                            </ActionButton>
                          </div>
                        ) : holdDraft === null ? (
                          <button
                            className="link-button hold-start"
                            onClick={() => setHoldDraft('')}
                            title="For a bug with more than one part, for example a backend fix by you and a frontend fix by a teammate. While it is set, the dev test checks only your part, the ticket is not moved and no new fix starts."
                          >
                            Another part of this bug is still open…
                          </button>
                        ) : (
                          <div className="hold-line">
                            <input
                              autoFocus
                              value={holdDraft}
                              onChange={(event) => setHoldDraft(event.target.value)}
                              placeholder="What is still open and who does it, for example: the frontend part, by Meital"
                              maxLength={120}
                              spellCheck={false}
                            />
                            <ActionButton className="btn btn-primary" disabled={holdDraft.trim() === ''} onClick={() => act(() => saveBugHold(ticket, bug.id, holdDraft.trim())).then(() => setHoldDraft(null))}>
                              Save
                            </ActionButton>
                            <button className="btn" onClick={() => setHoldDraft(null)}>
                              Cancel
                            </button>
                          </div>
                        )}
                        {idle && (stepsOf(card, view.settings.fullstack, view.holds[card.bug.id] ?? null).length > 0 || openPrButton(card)) && (
                          <div className="bug-card-actions">
                            {openPrButton(card)}
                            {stepsOf(card, view.settings.fullstack, view.holds[card.bug.id] ?? null).map((step) => (
                              <ActionButton className={step.primary ? 'btn btn-primary' : 'btn'} key={step.label} disabled={step.blocked !== undefined} title={step.blocked ?? step.hint} onClick={() => ask(step.request)}>
                                {step.label}
                              </ActionButton>
                            ))}
                          </div>
                        )}
                      </>
                    }
                  />
                )
              })}
          {board === 'bugs' && view && view.bugs.length > 0 && (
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
                                  <ActionButton className="link-button" onClick={() => card.working && stopJob(ticket, card.working.id).then((answer) => setJobs(answer.jobs))}>
                                    {card.working.state === 'queued' ? 'Remove' : 'Stop'}
                                  </ActionButton>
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
                                    <ActionButton className={step.primary ? 'btn btn-primary' : 'btn'} key={step.label} disabled={step.blocked !== undefined} title={step.blocked ?? step.hint} onClick={() => ask(step.request)}>
                                      {step.label}
                                    </ActionButton>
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
          <div className="group">
            <div className="group-head">
              <h3 className="group-title">Project actions</h3>
              <span className="group-caption">Each one starts a Claude run for the whole project</span>
            </div>
            <div className="action-grid">
              {ACTIONS.map((action) => {
                const running = asked(action.kind, ticket)
                const last = projectJobs.findLast((job) => job.kind === action.kind && job.subject === ticket && job.state !== 'queued' && job.state !== 'running') ?? null
                const blocked = action.needsChannel && !view?.settings.slackChannel ? 'Set the Slack channel below first' : null
                return (
                  <div className={action.primary ? 'action-tile action-tile-main' : 'action-tile'} key={action.kind}>
                    <div className="action-name">{action.label}</div>
                    <div className="action-what">{action.what}</div>
                    <div className={blocked || last?.state === 'failed' ? 'action-last action-last-problem' : 'action-last'} title={last ? last.summary : undefined}>
                      {blocked ?? (running ? 'Running now…' : last ? last.summary : 'Never run')}
                    </div>
                    <div className="action-foot">
                      <span className="run-when">{last && !blocked ? `Last run ${timeAgo(last.finishedAt ?? last.createdAt)}` : ''}</span>
                      <ActionButton className={action.primary ? 'btn btn-primary' : 'btn'} disabled={running || blocked !== null} onClick={() => ask({ kind: action.kind, subject: ticket, input: {} })}>
                        {running && <span className="spinner" />}
                        Run
                      </ActionButton>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          {projectJobs.length > 0 && (
            <div className="group">
              <div className="group-head">
                <h3 className="group-title">Runs</h3>
                <span className="group-caption">Newest first. Click a run to read Claude's answer</span>
              </div>
              <div className="inset-list">
                {shownRuns.map((job) => {
                  const live = job.state === 'running' || job.state === 'queued'
                  return (
                    <details className="run-row" key={job.id}>
                      <summary>
                        <span
                          className={`run-dot run-dot-${live ? 'live' : job.state === 'failed' ? 'failed' : job.needsYou ? 'new' : 'done'}`}
                          title={live ? 'Running' : job.state === 'failed' ? 'Failed' : job.needsYou ? 'New, not seen by you yet' : 'Done'}
                        >
                          {live && <span className="spinner" />}
                        </span>
                        <span className="run-title">
                          {JOB_TITLE[job.kind]}
                          {job.subject !== ticket && <span className="hub-code"> {job.subject}</span>}
                        </span>
                        <span className={job.state === 'failed' ? 'run-summary run-summary-failed' : 'run-summary'}>{job.summary}</span>
                        <span className="run-when" title={job.by === 'app' ? 'Started by the app' : 'Started by you'}>
                          {job.by === 'app' ? 'app' : 'you'} · {timeAgo(job.finishedAt ?? job.startedAt ?? job.createdAt)}
                        </span>
                        <span className="run-chevron" aria-hidden="true">
                          ›
                        </span>
                      </summary>
                      <div className="run-body">
                        {(live || job.next.length > 0 || job.needsYou) && (
                          <div className="automation-buttons">
                            {live && (
                              <ActionButton className="btn" onClick={() => stopJob(ticket, job.id).then((answer) => setJobs(answer.jobs))}>
                                {job.state === 'queued' ? 'Remove' : 'Stop'}
                              </ActionButton>
                            )}
                            {(job.kind === 'devtest' ? [] : job.next).map((next) => (
                              <ActionButton className="btn btn-primary" key={`${next.kind}:${next.subject}`} disabled={asked(next.kind, next.subject)} onClick={() => ask(next)}>
                                {JOB_TITLE[next.kind]}: {next.subject}
                              </ActionButton>
                            ))}
                            {job.needsYou && (
                              <ActionButton className="btn" onClick={() => dismissAutomationNotice(`job:${job.id}`).then(loadJobs)}>
                                Mark as seen
                              </ActionButton>
                            )}
                          </div>
                        )}
                        {job.kind === 'devtest' && job.state === 'done' ? (
                          <DevtestReport
                            job={job}
                            jobs={jobs}
                            fullstack={view?.settings.fullstack ?? null}
                            ask={ask}
                            asked={asked}
                            onDismiss={(title) => dismissDevtestBug(ticket, job.id, title).then((answer) => setJobs(answer.jobs))}
                            onChanged={loadJobs}
                            onOpenBug={(index) => openBugAt(job.id, index)}
                          />
                        ) : job.answer ? (
                          <ClaudeText text={readableAnswer(job.answer)} />
                        ) : (
                          <span className="muted">No answer yet.</span>
                        )}
                      </div>
                    </details>
                  )
                })}
              </div>
              {runsNewestFirst.length > shownRuns.length && (
                <button className="link-button group-more" onClick={() => setAllRuns(true)}>
                  Show {runsNewestFirst.length - shownRuns.length} earlier runs
                </button>
              )}
            </div>
          )}
          {view && view.rollouts.length > 0 && (
            <div className="group">
              <div className="group-head">
                <h3 className="group-title">Merged fixes</h3>
                <span className="group-caption">The app watches each merged bug fix until it is fully on demo</span>
              </div>
              {ROLLOUT_GROUPS.map((group) => {
                const rows = view.rollouts.filter((rollout) => group.states.includes(rollout.state))
                if (rows.length === 0) return null
                const list = (
                  <div className="inset-list">
                    {rows.map((rollout) => (
                      <details className="run-row" key={rollout.id}>
                        <summary>
                          <span className={`run-dot run-dot-${group.dot}`}>{group.dot === 'live' && <span className="spinner" />}</span>
                          <a className="hub-code" href={`?pr=${encodeURIComponent(rollout.id)}`} onClick={(event) => event.stopPropagation()} title="Open this pull request in the app">
                            #{rollout.number}
                          </a>
                          <span className="run-summary run-summary-main">{rollout.title}</span>
                          <span className={`state-pill state-pill-${group.dot}`}>{ROLLOUT_TEXT[rollout.state]}</span>
                          <span className="run-when">{rollout.lastCheckAt ? `checked ${timeAgo(rollout.lastCheckAt)}` : 'not checked yet'}</span>
                          <span className="run-chevron" aria-hidden="true">
                            ›
                          </span>
                        </summary>
                        <div className="run-body">
                          <div>{rollout.note || 'No details yet.'}</div>
                          {group.dot === 'failed' && (
                            <div className="automation-buttons">
                              <ActionButton className="btn" onClick={() => act(() => changeRollouts(ticket, 'recheck', [rollout.id]))} title="One small Claude run looks at demo again now">
                                Check again
                              </ActionButton>
                              <ActionButton className="btn" onClick={() => act(() => changeRollouts(ticket, 'hide', [rollout.id]))} title="Takes it off this list. Changes nothing else">
                                Remove from list
                              </ActionButton>
                            </div>
                          )}
                        </div>
                      </details>
                    ))}
                  </div>
                )
                return group.folded ? (
                  <details className="group-fold" key={group.title}>
                    <summary>
                      {rows.length} {group.title}
                      <span className="group-caption"> · {group.caption}</span>
                    </summary>
                    {group.dot === 'failed' && (
                      <div className="automation-buttons group-fold-actions">
                        <ActionButton
                          className="btn"
                          onClick={() =>
                            act(() =>
                              changeRollouts(
                                ticket,
                                'recheck',
                                rows.map((rollout) => rollout.id),
                              ),
                            )
                          }
                          title="One small Claude run per pull request looks at demo again now"
                        >
                          Check all again
                        </ActionButton>
                        <ActionButton
                          className="btn"
                          onClick={() =>
                            act(() =>
                              changeRollouts(
                                ticket,
                                'hide',
                                rows.map((rollout) => rollout.id),
                              ),
                            )
                          }
                          title="Takes them off this list. Changes nothing else"
                        >
                          Remove all from list
                        </ActionButton>
                      </div>
                    )}
                    {list}
                  </details>
                ) : (
                  <div key={group.title}>{list}</div>
                )
              })}
            </div>
          )}
          {settings && (
            <div className="group">
              <div className="group-head">
                <h3 className="group-title">Project settings</h3>
                <span className="file-spacer" />
                {changed && (
                  <ActionButton className="btn btn-primary" onClick={() => draft && save(draft)}>
                    Save changes
                  </ActionButton>
                )}
              </div>
              <div className="inset-list">
                <label className="opt-row">
                  <span className="opt-text">
                    <span className="opt-name">Automatic actions</span>
                    <span className="opt-note">The app acts by itself: investigates new bugs, starts fixes, watches merged fixes until they are on demo, then dev tests them. It never merges.</span>
                  </span>
                  <input className="switch" type="checkbox" role="switch" checked={settings.auto} onChange={() => save({ ...settings, auto: !settings.auto })} />
                </label>
                <label className="opt-row">
                  <span className="opt-text">
                    <span className="opt-name">Fullstack developer</span>
                    <span className="opt-note">Gets the frontend bugs: assigned in Linear and told in Slack.</span>
                  </span>
                  {people.length > 0 ? (
                    <select value={settings.fullstack ?? ''} onChange={(event) => setDraft({ ...settings, fullstack: event.target.value || null })}>
                      <option value="">nobody chosen</option>
                      {settings.fullstack && !people.includes(settings.fullstack) && <option value={settings.fullstack}>{settings.fullstack}</option>}
                      {people.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input value={settings.fullstack ?? ''} onChange={(event) => setDraft({ ...settings, fullstack: event.target.value || null })} placeholder="Name as in Linear" spellCheck={false} />
                  )}
                </label>
                <div className="opt-row">
                  <span className="opt-text">
                    <span className="opt-name">Slack channel</span>
                    <span className={channels?.error && !channels.loading ? 'opt-note action-last-problem' : 'opt-note'}>
                      {channels?.error && !channels.loading
                        ? channels.error
                        : channels?.loading
                          ? 'Claude is reading the channel list from Slack, about a minute…'
                          : `Where the project is discussed. Used for the spec comparison, improvement requests and questions.${channels && channels.channels.length > 0 ? ` ${channels.channels.length} channels to choose from.` : ''}`}
                    </span>
                  </span>
                  <span className="automation-channel">
                    <input
                      list={`slack-channels-${ticket}`}
                      value={settings.slackChannel ?? ''}
                      onChange={(event) => setDraft({ ...settings, slackChannel: event.target.value || null })}
                      placeholder={channels && channels.channels.length > 0 ? 'Type to search' : '#channel-name'}
                      spellCheck={false}
                      aria-label="Slack channel"
                    />
                    <datalist id={`slack-channels-${ticket}`}>
                      {(channels?.channels ?? []).map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                    <ActionButton
                      className="btn"
                      type="button"
                      disabled={channels?.loading === true}
                      title={channels?.loadedAt ? `Loaded ${timeAgo(channels.loadedAt)}. Claude reads the list from Slack; it takes about a minute.` : 'Claude reads the list of channels from Slack; it takes about a minute.'}
                      onClick={() =>
                        loadSlackChannels(ticket)
                          .then(setChannels)
                          .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
                      }
                    >
                      {channels?.loading && <span className="spinner" />}
                      {channels && channels.channels.length > 0 ? 'Reload list' : 'Load list'}
                    </ActionButton>
                  </span>
                </div>
              </div>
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
      {bugJob && paramBug && (
        <BugPopup
          job={bugJob}
          jobs={jobs}
          bug={paramBug}
          fullstack={view?.settings.fullstack ?? null}
          ask={ask}
          asked={asked}
          onDismiss={(title) => void dismissDevtestBug(ticket, bugJob.id, title).then((answer) => setJobs(answer.jobs))}
          onClose={() => setUrlParams({ bug: null })}
        />
      )}
    </section>
  )
}
