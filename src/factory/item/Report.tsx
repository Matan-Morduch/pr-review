import { useState } from 'react'
import { dismissDevtestBug, type JobView, requestJob } from '../../api'
import { bugOutcome, bugSubject, mediaUrl, parseDevtest, ticketRequest } from '../../hub/devtest'
import { Btn, Label, Pill, Row, Sheet, Stats } from '../ui/kit'
import { timeAgo } from '../../lib/time'

export const Report = ({ job, jobs, project, channel, saved }: { job: JobView; jobs: JobView[]; project: string; channel: string | null; saved: () => Promise<void> }) => {
  const [posting, setPosting] = useState(false)
  const [creating, setCreating] = useState(false)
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
    await requestJob(project, { kind: 'ask', subject: `${report.questions.length} questions`, input: { questions: report.questions.map((question, at) => `${at + 1}. ${question}`).join('\n') } })
    setPosting(false)
    await saved()
  }
  return (
    <section id="report" aria-label="Dev test report" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="sf-section-head">
        <Label>Dev test report · {timeAgo(job.finishedAt ?? job.createdAt)}</Label>
        <div className="sf-right">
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
            {bugs.map(({ bug, outcome }) => (
              <Row
                key={bug.title}
                tone={outcome.state === 'created' ? 'done' : outcome.state === 'creating' ? 'moving' : outcome.state === 'dismissed' ? 'waiting' : 'you'}
                title={bug.title}
                pill={<Pill>{`${bug.area} · ${bug.sure ? 'confident' : 'not sure'}`}</Pill>}
                detail={outcome.state === 'created' ? `Ticket ${outcome.id}` : outcome.state === 'creating' ? 'Creating the ticket…' : outcome.state === 'dismissed' ? 'Not a bug' : outcome.state === 'failed' ? 'The ticket was not created' : bug.actual || bug.summary}
                actions={(outcome.state === 'none' || outcome.state === 'failed') && <Btn look="ghost" onClick={() => dismissDevtestBug(project, job.id, bug.title).then(saved)}>Not a bug</Btn>}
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
          <summary>Test cases ({report.cases.length})</summary>
          <ul className="sf-group">
            {report.cases.map((entry) => (
              <Row key={entry.id} tone={entry.passed ? 'done' : 'stopped'} title={entry.title} detail={[entry.id, entry.passed ? 'passed' : 'failed', entry.note].filter(Boolean).join(' · ')} />
            ))}
          </ul>
        </details>
      )}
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
