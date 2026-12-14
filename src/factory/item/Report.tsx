import { useState } from 'react'
import { dismissDevtestBug, type JobView, requestJob, rewriteDevtest } from '../../api'
import { MarkdownDoc } from '../../components/Markdown'
import { bugMedia, bugOutcome, bugSubject, type DevtestBug, isShortFormat, mediaUrl, parseDevtest, ticketRequest } from '../../hub/devtest'
import { readableAnswer } from '../../hub/jobs'
import { MediaStrip } from '../../hub/MediaViewer'
import { tried } from '../activity/parts'
import { itemLink } from '../shell/routes'
import { TicketSheet } from './BugStory'
import { Btn, Label, Pill, Row, Sheet, Stats } from '../ui/kit'
import { timeAgo } from '../../lib/time'

export const Report = ({ job, jobs, project, channel, fullstack, title = 'Dev test report', saved }: { job: JobView; jobs: JobView[]; project: string; channel: string | null; fullstack: string | null; title?: string; saved: () => Promise<void> }) => {
  const [posting, setPosting] = useState(false)
  const [creating, setCreating] = useState(false)
  const [ticketFor, setTicketFor] = useState<DevtestBug | null>(null)
  const report = parseDevtest(job.result)
  if (!report) return null
  const dismissed = job.dismissed ?? []
  const bugs = report.bugs.map((bug) => ({ bug, outcome: bugOutcome(bug.title, dismissed, jobs) }))
  const open = bugs.filter(({ outcome }) => outcome.state === 'none' || outcome.state === 'failed')
  const asked = jobs.some((candidate) => candidate.kind === 'ask' && candidate.createdAt > job.createdAt && candidate.state !== 'failed')
  const create = async () => {
    for (const { bug } of open) await requestJob(project, ticketRequest(bug, undefined, job.id))
    setCreating(false)
    await saved()
  }
  const post = async () => {
    await requestJob(project, { kind: 'ask', subject: report.questions.length === 1 ? '1 question' : `${report.questions.length} questions`, input: { questions: report.questions.map((question, at) => `${at + 1}. ${question}`).join('\n') } })
    setPosting(false)
    await saved()
  }
  return (
    <section id="report" aria-label="Dev test report" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-8)' }}>
      <div className="sf-section-head">
        <Label>{title} · {timeAgo(job.finishedAt ?? job.createdAt)}</Label>
        <div className="sf-right">
          {!isShortFormat(report) && job.sessionId && (
            <Btn look="ghost" title="Claude writes this report again, short and plain. It does not test again." onClick={() => tried(() => rewriteDevtest(job.id), 'Claude writes the report again. It shows here when it is ready.').then(saved)}>
              Rewrite short
            </Btn>
          )}
          {report.runUrl && (
            <a className="sf-btn ghost" href={report.runUrl} target="_blank" rel="noreferrer">
              CI run
            </a>
          )}
          {report.video && (
            <a className="sf-btn" href={mediaUrl(job.id, report.video)} target="_blank" rel="noreferrer">
              Watch the run
            </a>
          )}
        </div>
      </div>
      <Stats
        items={[
          { label: 'Score', value: `${report.passed} / ${report.passed + report.failed}` },
          { label: 'Bugs found', value: String(report.bugs.length) },
          { label: 'Questions', value: String(report.questions.length) },
        ]}
      />
      {bugs.length > 0 && (
        <>
          <div className="sf-section-head">
            <Label>Bugs found</Label>
            {open.length > 0 && (
              <div className="sf-right">
                <Btn onClick={() => setCreating(true)}>
                  Create {open.length} ticket{open.length === 1 ? '' : 's'}…
                </Btn>
              </div>
            )}
          </div>
          <ul className="sf-group">
            {bugs.map(({ bug, outcome }, at) => (
              <Row
                key={bug.title}
                tone={outcome.state === 'created' ? 'done' : outcome.state === 'creating' ? 'moving' : outcome.state === 'dismissed' ? 'waiting' : 'you'}
                title={bug.title}
                href={outcome.state === 'dismissed' ? undefined : itemLink(`bug:dt:${job.id}:${at}`)}
                pill={<Pill>{`${bug.area} · ${bug.sure ? 'confident' : 'not sure'}`}</Pill>}
                detail={outcome.state === 'created' ? `Ticket ${outcome.id}` : outcome.state === 'creating' ? 'Creating the ticket…' : outcome.state === 'dismissed' ? 'Not a bug' : outcome.state === 'failed' ? 'The ticket was not created' : bug.actual || bug.summary}
                why={bugMedia(bug).length > 0 && <MediaStrip jobId={job.id} media={bugMedia(bug)} limit={3} />}
                actions={
                  (outcome.state === 'none' || outcome.state === 'failed') && (
                    <>
                      <Btn look="ghost" onClick={() => dismissDevtestBug(project, job.id, bug.title).then(saved)}>
                        Not a bug
                      </Btn>
                      <Btn onClick={() => setTicketFor(bug)}>Ticket…</Btn>
                    </>
                  )
                }
              />
            ))}
          </ul>
        </>
      )}
      {report.questions.length > 0 && (
        <>
          <div className="sf-section-head">
            <Label>Questions for product · {report.questions.length}</Label>
            <div className="sf-right">{asked ? <Pill tone="done">Posted</Pill> : <Btn onClick={() => setPosting(true)}>Post questions to Slack…</Btn>}</div>
          </div>
          <ul className="sf-group">
            {report.questions.map((question) => (
              <Row key={question} tone={asked ? 'waiting' : 'you'} title={question} />
            ))}
          </ul>
        </>
      )}
      {report.cases.length > 0 && (
        <details>
          <summary>Test cases ({report.cases.length === report.passed + report.failed ? report.cases.length : `${report.cases.length} of ${report.passed + report.failed} listed`})</summary>
          <ul className="sf-group">
            {report.cases.map((entry) => (
              <Row key={entry.id} tone={entry.passed ? 'done' : 'stopped'} title={entry.title} detail={[entry.id, entry.passed ? 'passed' : 'failed', entry.note].filter(Boolean).join(' · ')} why={entry.media.length > 0 && <MediaStrip jobId={job.id} media={entry.media} limit={4} />} />
            ))}
          </ul>
        </details>
      )}
      {(report.setup || job.answer) && (
        <details>
          <summary className="sf-muted">Setup and Claude's full answer</summary>
          {report.setup && <MarkdownDoc text={report.setup} />}
          {job.answer && <MarkdownDoc text={readableAnswer(job.answer)} />}
        </details>
      )}
      {ticketFor && <TicketSheet bug={ticketFor} job={job} fullstack={fullstack} ask={(request) => requestJob(project, request).then(saved)} onClose={() => setTicketFor(null)} />}
      {creating && (
        <Sheet
          title={`Create ${open.length} ticket${open.length === 1 ? '' : 's'} in Linear?`}
          onClose={() => setCreating(false)}
          actions={
            <>
              <Btn onClick={() => setCreating(false)}>Cancel</Btn>
              <Btn look="primary" onClick={create}>
                Yes, create {open.length === 1 ? 'it' : 'them'}
              </Btn>
            </>
          }
        >
          <span className="sf-muted">New bug tickets under {project}, assigned to you.</span>
          <ul>
            {open.map(({ bug }) => (
              <li key={bug.title}>{bugSubject(bug.title)}</li>
            ))}
          </ul>
        </Sheet>
      )}
      {posting && (
        <Sheet
          title="Post questions to Slack"
          onClose={() => setPosting(false)}
          actions={
            <>
              <Btn onClick={() => setPosting(false)}>Cancel</Btn>
              <Btn look="primary" disabled={!channel} onClick={post}>
                Post
              </Btn>
            </>
          }
        >
          <span className="sf-muted">{channel ? `Posted as you in ${channel}, one thread per question.` : 'No Slack channel is set for this project. Set it in Settings first.'}</span>
          <ol>
            {report.questions.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ol>
        </Sheet>
      )}
    </section>
  )
}
