import { useCallback, useEffect, useState } from 'react'
import { changeImprovement, fetchImprovements, type JobView, moveTicket } from '../api'
import { ActionButton } from '../components/ActionButton'
import { ClaudeText } from '../components/Markdown'
import { timeAgo } from '../lib/time'
import { combinedPrState, type Improvement, moveOffer, IMPROVEMENT_COLUMNS, improvementColumn, prNumbersOf, jobsOfImprovement, lastDevtestOf, sections, STAGE_TEXT, STATUS_LABEL, stageOf } from './improvements'
import { type PrStates, prNumberOf } from './automation'
import { DevtestReport } from './DevtestReport'
import { parseDevtest, scoreLine } from './devtest'
import type { JobRequest } from './jobs'
import { StepTrack } from './StepTrack'
import { Group, Popup } from '../components/Popup'
import { slackHref } from '../lib/slackLink'
import { setUrlParams, useUrlParam } from '../lib/urlParam'

interface Props {
  ticket: string
  ticketStates: Record<string, string>
  jobs: JobView[]
  channel: string | null
  ask: (job: JobRequest) => unknown
  asked: (kind: string, subject: string) => boolean
  onStop: (jobId: string) => unknown
  prStates: PrStates
  onDemoPrs: ReadonlySet<number>
  fullstack: string | null
  onDismissBug: (jobId: string, title: string) => unknown
  onSync: () => Promise<unknown>
  onOpenBug: (jobId: string, index: number) => void
}

const ticketOf = (item: Improvement, jobs: JobView[]): string => {
  const built = jobs.findLast((job) => job.kind === 'build' && job.subject === item.id && typeof job.result?.ticket === 'string' && job.result.ticket !== '')
  return typeof built?.result?.ticket === 'string' ? built.result.ticket : ''
}

const MoveAfterDevTest = ({ project, ticket, state, report }: { project: string; ticket: string; state: string | null; report: ReturnType<typeof parseDevtest> }) => {
  const [moving, setMoving] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const offer = moveOffer(report, state)
  if (done) return <p className="dt-move muted">{done}</p>
  if (!ticket || offer.length === 0) return null
  const move = (target: string) => {
    setMoving(target)
    setError(null)
    return moveTicket(project, ticket, target)
      .then((answer) => setDone(answer.moved))
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setMoving(null))
  }
  return (
    <div className="dt-move">
      <span>
        Dev test passed. {ticket} is {state}. Move it to:
      </span>
      {offer.map((target) => (
        <ActionButton key={target} className={target === offer[0] ? 'btn btn-primary' : 'btn'} disabled={moving !== null} onClick={() => move(target)}>
          {moving === target ? 'Moving…' : target}
        </ActionButton>
      ))}
      {error && <span className="hub-text-changed">{error}</span>}
    </div>
  )
}

const appLinkOf = (prUrl: string): string | null => {
  const found = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(prUrl)
  return found ? `?pr=${encodeURIComponent(`${found[1]}#${found[2]}`)}` : null
}

const download = (item: Improvement) => {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([`# ${item.title}\n\n${item.research ?? ''}\n`], { type: 'text/markdown' }))
  link.download = `${item.id}-${item.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 50)}.md`
  link.click()
  URL.revokeObjectURL(link.href)
}

export const ImprovementsList = ({ ticket, ticketStates, jobs, channel, ask, asked, onStop, prStates, onDemoPrs, fullstack, onDismissBug, onSync, onOpenBug }: Props) => {
  const selected = useUrlParam('improvement')
  const setSelected = (id: string | null) => setUrlParams({ improvement: id, bug: null, orchestrator: null })
  const [items, setItems] = useState<Improvement[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const finished = jobs.filter((job) => (job.kind === 'improvements' || job.kind === 'research' || job.kind === 'build') && (job.state === 'done' || job.state === 'failed')).length
  const load = useCallback(() => {
    fetchImprovements(ticket)
      .then((answer) => setItems(answer.items))
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  }, [ticket])
  useEffect(load, [load, finished])
  const change = (id: string, next: { ignored?: boolean; seen?: true; wait?: boolean }) =>
    changeImprovement(ticket, { id, ...next })
      .then((answer) => setItems(answer.items))
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  const checking = asked('improvements', ticket)
  const lastCheck = jobs.findLast((job) => job.kind === 'improvements' && job.subject === ticket && job.state === 'done')
  const { active, waiting, closed, ignored } = sections(items ?? [])
  const inputOf = (item: Improvement) => ({ id: item.id, title: item.title, detail: item.detail, link: item.link })

  const onBoard = [...active, ...closed.filter((item) => item.status === 'built')]
  const columnOf = (item: Improvement) => {
    const numbers = prNumbersOf(item)
    return improvementColumn(item, jobs, combinedPrState(numbers.map((number) => prStates[number] ?? null)), numbers.some((number) => onDemoPrs.has(number)))
  }
  const repoOf = (item: Improvement) => /github\.com\/([^/]+\/[^/]+)\/pull/.exec(item.prUrl ?? '')?.[1] ?? 'anchor-g/mono'
  const sync = () =>
    Promise.all([onSync(), fetchImprovements(ticket).then((answer) => setItems(answer.items))]).catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  const open = (item: Improvement) => {
    setSelected(item.id)
    if (item.news !== null) change(item.id, { seen: true })
  }
  const chosen = onBoard.find((item) => item.id === selected) ?? null
  const chosenTest = chosen ? (lastDevtestOf(chosen.id, jobs) ?? null) : null

  const card = (item: Improvement) => {
    const column = columnOf(item)
    const working = jobsOfImprovement(item.id, jobs).findLast((job) => job.state === 'queued' || job.state === 'running') ?? null
    const test = lastDevtestOf(item.id, jobs)
    const testing = test && (test.state === 'queued' || test.state === 'running')
    const report = test?.state === 'done' ? parseDevtest(test.result) : null
    const prLink = item.prUrl ? appLinkOf(item.prUrl) : null
    const scope = ticketOf(item, jobs)
    return (
      <div
        className={item.news ? 'bug-card bug-card-new' : selected === item.id ? 'bug-card bug-card-on' : 'bug-card'}
        key={item.id}
        role="button"
        tabIndex={0}
        title="Open it"
        onClick={(event) => (event.target as HTMLElement).closest('button, a') === null && open(item)}
        onKeyDown={(event) => event.key === 'Enter' && event.target === event.currentTarget && open(item)}
      >
        <div className="bug-card-head">
          <span className={`state-pill state-pill-${item.status}`}>{STATUS_LABEL[item.status]}</span>
          {item.news && <span className="hub-text-changed">{item.news}</span>}
          {scope && <span className="hub-code">{scope}</span>}
        </div>
        <div className="bug-card-title">{item.title}</div>
        {prLink && (
          <div className="bug-card-meta">
            <a href={prLink}>#{prNumberOf(item.prUrl)}</a>
          </div>
        )}
        {(working || testing) && (
          <div className="bug-card-working">
            <span className="spinner" />
            <span>{testing ? 'Dev testing on demo…' : STAGE_TEXT[stageOf(item, jobs)]}</span>
          </div>
        )}
        {!testing && report && <div className={report.bugs.length > 0 || report.failed > 0 ? 'bug-card-result hub-text-changed' : 'bug-card-result'}>Dev test: {scoreLine(report)}</div>}
        {!testing && !working && (column === 'devtest' || column === 'demo') && (
          <div className="bug-card-actions">
            <ActionButton
              className={column === 'devtest' ? 'btn btn-primary' : 'btn'}
              disabled={asked('devtest', item.id)}
              title="Claude dev tests only this improvement on demo with Playwright and reports each bug with its own buttons. No pull request."
              onClick={() => ask({ kind: 'devtest', subject: item.id, input: { scope: scope || item.id, what: item.title } })}
            >
              {report ? 'Dev test again' : column === 'devtest' ? 'Dev test this' : 'Dev test now'}
            </ActionButton>
          </div>
        )}
      </div>
    )
  }

  const body = (item: Improvement) => {
    const working = jobsOfImprovement(item.id, jobs).findLast((job) => job.state === 'queued' || job.state === 'running') ?? null
    const starting = asked('research', item.id) || asked('build', item.id)
    const prLink = item.prUrl ? appLinkOf(item.prUrl) : null
    const steps = working?.steps ?? null
    const isWaiting = (item.waitingSince ?? null) !== null
    return (
      <>
          {item.update && (
            <div className="improve-update">
              <strong>From Slack, {timeAgo(item.updatedAt)}:</strong> {item.update}
            </div>
          )}
          <div>
            {item.detail}{' '}
            {item.link && (
              <a href={slackHref(item.link)} target={slackHref(item.link) === item.link ? '_blank' : undefined} rel="noreferrer">
                Open the Slack thread
              </a>
            )}
          </div>
          {steps && working && <StepTrack steps={steps} />}
          <div className="automation-buttons">
            {working ? (
              <ActionButton className="btn" onClick={() => onStop(working.id)}>
                {working.state === 'queued' ? 'Remove from the queue' : 'Stop'}
              </ActionButton>
            ) : item.ignored ? (
              <ActionButton className="btn" onClick={() => change(item.id, { ignored: false })}>
                Put back on the list
              </ActionButton>
            ) : isWaiting ? (
              <ActionButton className="btn" onClick={() => change(item.id, { wait: false })}>
                Bring it back now
              </ActionButton>
            ) : (
              <>
                {prLink && (
                  <a className="btn btn-primary" href={prLink}>
                    Open the PR
                  </a>
                )}
                <ActionButton
                  className={item.research || item.prUrl ? 'btn' : 'btn btn-primary'}
                  disabled={starting}
                  onClick={() => ask({ kind: 'research', subject: item.id, input: inputOf(item) })}
                  title="Claude reads the thread, the spec and the code, and writes its opinion and how to build it. Changes nothing."
                >
                  {item.research ? 'Research again' : 'Research it'}
                </ActionButton>
                <ActionButton
                  className={item.research && !item.prUrl ? 'btn btn-primary' : 'btn'}
                  disabled={starting}
                  onClick={() => ask({ kind: 'build', subject: item.id, input: inputOf(item) })}
                  title="A Claude agent creates the Linear ticket if there is none, builds it on a new branch and opens a draft pull request for you to review. It continues from the research when there is one. It never merges."
                >
                  {item.prUrl ? 'Build again' : 'Make it a task: build it'}
                </ActionButton>
                {item.link && (item.status === 'undecided' || item.status === 'todo') && (
                  <ActionButton
                    className="btn"
                    onClick={() => change(item.id, { wait: true })}
                    title="Takes it off the list until someone writes in its Slack thread again. The next Slack check that finds a newer message brings it back."
                  >
                    Back when there are new replies
                  </ActionButton>
                )}
                <ActionButton className="btn" onClick={() => change(item.id, { ignored: true })} title="Takes it off the list. A later check of Slack does not bring it back.">
                  Not interested
                </ActionButton>
              </>
            )}
          </div>
          {item.research && (
            <div className="improve-research">
              <div className="improve-research-head">
                <strong>Claude's research</strong>
                <span className="muted">{item.researchedAt ? timeAgo(item.researchedAt) : ''}</span>
                <span className="file-spacer" />
                <button className="link-button" onClick={() => download(item)}>
                  Download as .md
                </button>
              </div>
              <ClaudeText text={item.research} />
            </div>
          )}
      </>
    )
  }

  const row = (item: Improvement) => {
    const stage = stageOf(item, jobs)
    const working = jobsOfImprovement(item.id, jobs).findLast((job) => job.state === 'queued' || job.state === 'running') ?? null
    const starting = asked('research', item.id) || asked('build', item.id)
    const prLink = item.prUrl ? appLinkOf(item.prUrl) : null
    const steps = working?.steps ?? null
    const nowStep = steps?.find((step) => step.state === 'now') ?? null
    const stageText = working && nowStep ? `${STAGE_TEXT[stage].replace('…', '')} · ${nowStep.label}` : STAGE_TEXT[stage]
    const isWaiting = (item.waitingSince ?? null) !== null
    return (
      <details className="run-row" key={item.id} onToggle={(event) => event.currentTarget.open && item.news !== null && change(item.id, { seen: true })}>
        <summary>
          <span className={`run-dot run-dot-${working ? 'live' : item.news ? 'new' : 'idle'}`} title={item.news === 'new' ? 'New since you last looked' : item.news === 'updated' ? 'Changed since you last looked' : undefined}>
            {working && <span className="spinner" />}
          </span>
          <span className={`state-pill state-pill-${item.status}`}>{STATUS_LABEL[item.status]}</span>
          <span className="run-summary run-summary-main">
            <strong>{item.title}</strong>
            {item.news === 'updated' && item.update ? <span className="improve-update"> · {item.update}</span> : item.detail ? <span className="muted"> · {item.detail}</span> : null}
          </span>
          <span className={stage === 'failed' ? 'run-when action-last-problem' : 'run-when'}>{isWaiting ? `Waiting for new replies since ${timeAgo(item.waitingSince ?? '')}` : stageText}</span>
          <span className="run-chevron" aria-hidden="true">
            ›
          </span>
        </summary>
        <div className="run-body">{body(item)}</div>
      </details>
    )
  }

  const fold = (title: string, rows: Improvement[]) =>
    rows.length > 0 && (
      <details className="group-fold">
        <summary>
          {rows.length} {title}
        </summary>
        <div className="inset-list">{rows.map((item) => row(item))}</div>
      </details>
    )

  return (
    <div className="group">
      <div className="group-head">
        <h3 className="group-title">Improvement requests</h3>
        <span className="group-caption">{lastCheck ? `Slack checked ${timeAgo(lastCheck.finishedAt ?? lastCheck.createdAt)}. ` : ''}The list is kept: a check only adds what is new or changed</span>
        <span className="file-spacer" />
        <ActionButton
          className="btn"
          disabled={checking || !channel}
          title={channel ? 'Claude reads the channel again and updates this list. Writes nothing in Slack.' : 'Set the Slack channel below first'}
          onClick={() => ask({ kind: 'improvements', subject: ticket, input: {} })}
        >
          {checking && <span className="spinner" />}
          {checking ? 'Checking Slack…' : 'Check Slack now'}
        </ActionButton>
      </div>
      {error && <div className="banner banner-error">{error}</div>}
      {items !== null && items.length === 0 && (
        <div className="muted improve-empty">{channel ? 'Nothing on the list yet. "Check Slack now" fills it; it takes a few minutes.' : 'Set the Slack channel of this project below, then check Slack.'}</div>
      )}
      {onBoard.length > 0 && (
        <div className="bug-board improve-board">
          {IMPROVEMENT_COLUMNS.map((column) => {
            const inColumn = onBoard.filter((item) => columnOf(item) === column.column)
            return (
              <div className="bug-column" key={column.column}>
                <div className="bug-column-head" title={column.hint}>
                  {column.title} <span className="muted">{inColumn.length}</span>
                </div>
                <div className="bug-column-cards">{inColumn.map(card)}</div>
                {inColumn.length === 0 && <div className="bug-column-empty muted">nothing here</div>}
              </div>
            )
          })}
        </div>
      )}
      {chosen && (
        <Popup
          title={chosen.title}
          kicker={
            <>
              <span className="ap-tag ap-tag-blue">{IMPROVEMENT_COLUMNS.find((column) => column.column === columnOf(chosen))?.title}</span>
              <span className="ap-tag">{STATUS_LABEL[chosen.status]} in Slack</span>
              <ActionButton className="ap-sync" busyText="Syncing…" onClick={sync} title="Reads the pull requests from GitHub and the rollout to demo again now. The app also does this by itself every few minutes">
                ↻ Sync
              </ActionButton>
            </>
          }
          onClose={() => setSelected(null)}
        >
          {prNumbersOf(chosen).length > 0 && (
            <Group title="Pull requests, live from GitHub" className="ap-list">
              {prNumbersOf(chosen).map((number) => {
                const state = prStates[number] ?? null
                const own = appLinkOf(`https://github.com/${repoOf(chosen)}/pull/${number}`)
                return (
                  <a key={number} className="ap-row ap-link-row" href={own ?? `https://github.com/${repoOf(chosen)}/pull/${number}`}>
                    <span className="ap-row-text">#{number}</span>
                    <span className={`ap-state ap-state-${state ?? 'unknown'}`}>{state === 'merged' ? (onDemoPrs.has(number) ? 'Merged · on demo' : 'Merged') : state === 'open' ? 'Open' : state === 'closed' ? 'Closed' : 'Not in this project'}</span>
                  </a>
                )
              })}
            </Group>
          )}
          <div className="improve-popup">{body(chosen)}</div>
          {chosenTest && chosenTest.state === 'done' && (
            <section className="dt-section">
              <h4 className="dt-heading">Dev test on demo</h4>
              <MoveAfterDevTest key={`${chosen.id}:${chosenTest.id}`} project={ticket} ticket={ticketOf(chosen, jobs)} state={ticketStates[ticketOf(chosen, jobs)] ?? null} report={parseDevtest(chosenTest.result)} />
              <DevtestReport job={chosenTest} jobs={jobs} fullstack={fullstack} ask={ask} asked={asked} onDismiss={(title) => onDismissBug(chosenTest.id, title)} onOpenBug={(index) => onOpenBug(chosenTest.id, index)} />
            </section>
          )}
        </Popup>
      )}
      {items !== null && items.length > 0 && onBoard.length === 0 && <div className="muted improve-empty">Nothing open. Everything asked for is built, declined or set aside.</div>}
      {fold('waiting for new replies in Slack', waiting)}
      {fold('declined', closed.filter((item) => item.status === 'declined'))}
      {fold('not interested', ignored)}
    </div>
  )
}
