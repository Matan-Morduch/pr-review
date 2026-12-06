import { useCallback, useEffect, useState } from 'react'
import { changeImprovement, fetchImprovements, type JobView } from '../api'
import { ClaudeText } from '../components/Markdown'
import { timeAgo } from '../lib/time'
import { type Improvement, jobsOfImprovement, sections, STAGE_TEXT, STATUS_LABEL, stageOf } from './improvements'
import type { JobRequest } from './jobs'
import { StepTrack } from './StepTrack'
import { slackHref } from '../lib/slackLink'

interface Props {
  ticket: string
  jobs: JobView[]
  channel: string | null
  ask: (job: JobRequest) => void
  asked: (kind: string, subject: string) => boolean
  onStop: (jobId: string) => void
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

export const ImprovementsList = ({ ticket, jobs, channel, ask, asked, onStop }: Props) => {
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
    void changeImprovement(ticket, { id, ...next })
      .then((answer) => setItems(answer.items))
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  const checking = asked('improvements', ticket)
  const lastCheck = jobs.findLast((job) => job.kind === 'improvements' && job.subject === ticket && job.state === 'done')
  const { active, waiting, closed, ignored } = sections(items ?? [])
  const inputOf = (item: Improvement) => ({ id: item.id, title: item.title, detail: item.detail, link: item.link })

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
        <div className="run-body">
          {item.update && (
            <div className="improve-update">
              <strong>What changed:</strong> {item.update}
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
              <button className="btn" onClick={() => onStop(working.id)}>
                {working.state === 'queued' ? 'Remove from the queue' : 'Stop'}
              </button>
            ) : item.ignored ? (
              <button className="btn" onClick={() => change(item.id, { ignored: false })}>
                Put back on the list
              </button>
            ) : isWaiting ? (
              <button className="btn" onClick={() => change(item.id, { wait: false })}>
                Bring it back now
              </button>
            ) : (
              <>
                {prLink && (
                  <a className="btn btn-primary" href={prLink}>
                    Open the PR
                  </a>
                )}
                <button
                  className={item.research || item.prUrl ? 'btn' : 'btn btn-primary'}
                  disabled={starting}
                  onClick={() => ask({ kind: 'research', subject: item.id, input: inputOf(item) })}
                  title="Claude reads the thread, the spec and the code, and writes its opinion and how to build it. Changes nothing."
                >
                  {item.research ? 'Research again' : 'Research it'}
                </button>
                <button
                  className={item.research && !item.prUrl ? 'btn btn-primary' : 'btn'}
                  disabled={starting}
                  onClick={() => ask({ kind: 'build', subject: item.id, input: inputOf(item) })}
                  title="A Claude agent creates the Linear ticket if there is none, builds it on a new branch and opens a draft pull request for you to review. It continues from the research when there is one. It never merges."
                >
                  {item.prUrl ? 'Build again' : 'Make it a task: build it'}
                </button>
                {item.link && (item.status === 'undecided' || item.status === 'todo') && (
                  <button
                    className="btn"
                    onClick={() => change(item.id, { wait: true })}
                    title="Takes it off the list until someone writes in its Slack thread again. The next Slack check that finds a newer message brings it back."
                  >
                    Back when there are new replies
                  </button>
                )}
                <button className="btn" onClick={() => change(item.id, { ignored: true })} title="Takes it off the list. A later check of Slack does not bring it back.">
                  Not interested
                </button>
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
        </div>
      </details>
    )
  }

  const fold = (title: string, rows: Improvement[]) =>
    rows.length > 0 && (
      <details className="group-fold">
        <summary>
          {rows.length} {title}
        </summary>
        <div className="inset-list">{rows.map(row)}</div>
      </details>
    )

  return (
    <div className="group">
      <div className="group-head">
        <h3 className="group-title">Improvement requests</h3>
        <span className="group-caption">{lastCheck ? `Slack checked ${timeAgo(lastCheck.finishedAt ?? lastCheck.createdAt)}. ` : ''}The list is kept: a check only adds what is new or changed</span>
        <span className="file-spacer" />
        <button
          className="btn"
          disabled={checking || !channel}
          title={channel ? 'Claude reads the channel again and updates this list. Writes nothing in Slack.' : 'Set the Slack channel below first'}
          onClick={() => ask({ kind: 'improvements', subject: ticket, input: {} })}
        >
          {checking && <span className="spinner" />}
          {checking ? 'Checking Slack…' : 'Check Slack now'}
        </button>
      </div>
      {error && <div className="banner banner-error">{error}</div>}
      {items !== null && items.length === 0 && (
        <div className="muted improve-empty">{channel ? 'Nothing on the list yet. "Check Slack now" fills it; it takes a few minutes.' : 'Set the Slack channel of this project below, then check Slack.'}</div>
      )}
      {active.length > 0 && <div className="inset-list">{active.map(row)}</div>}
      {items !== null && items.length > 0 && active.length === 0 && <div className="muted improve-empty">Nothing open. Everything asked for is built, declined or set aside.</div>}
      {fold('waiting for new replies in Slack', waiting)}
      {fold('built or declined', closed)}
      {fold('not interested', ignored)}
    </div>
  )
}
