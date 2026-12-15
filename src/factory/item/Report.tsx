import { useState } from 'react'
import { type JobView, requestJob, rewriteDevtest } from '../../api'
import { MarkdownDoc } from '../../components/Markdown'
import { bugOutcome, bugSubject, isShortFormat, mediaUrl, parseDevtest, ticketRequest } from '../../hub/devtest'
import { readableAnswer } from '../../hub/jobs'
import { MediaStrip } from '../../hub/MediaViewer'
import { tried } from '../activity/parts'
import { Btn, Label, Row, Sheet, Stats } from '../ui/kit'
import { timeAgo } from '../../lib/time'

export const Report = ({ job, jobs, project, title = 'Dev test report', saved }: { job: JobView; jobs: JobView[]; project: string; title?: string; saved: () => Promise<void> }) => {
  const [creating, setCreating] = useState(false)
  const report = parseDevtest(job.result)
  if (!report) return null
  const dismissed = job.dismissed ?? []
  const bugs = report.bugs.map((bug) => ({ bug, outcome: bugOutcome(bug.title, dismissed, jobs) }))
  const open = bugs.filter(({ outcome }) => outcome.state === 'none' || outcome.state === 'failed')
  const create = async () => {
    for (const { bug } of open) await requestJob(project, ticketRequest(bug, undefined, job.id))
    setCreating(false)
    await saved()
  }
  return (
    <section id="report" aria-label="Dev test report" className="sf-item-part">
      <div className="sf-section-head">
        <Label>{title} · {timeAgo(job.finishedAt ?? job.createdAt)}</Label>
        <div className="sf-right">
          {open.length > 0 && (
            <Btn title="The bugs are in Waiting on you, each with its screenshots on its own page" onClick={() => setCreating(true)}>
              Create {open.length} ticket{open.length === 1 ? '' : 's'}…
            </Btn>
          )}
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
    </section>
  )
}
