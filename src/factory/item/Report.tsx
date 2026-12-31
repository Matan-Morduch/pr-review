import { useState } from 'react'
import { type JobView, requestJob, rewriteDevtest } from '../../api'
import { bugOutcome, bugSubject, isShortFormat, mediaUrl, parseDevtest, ticketRequest } from '../../hub/devtest'
import type { DevtestQuestionMark } from '../../hub/devtestQuestions'
import { isSettled } from '../../hub/testSettled'
import type { PrStateName } from '../outsidePrs'
import { useResource } from '../shell/api'
import { tried } from '../activity/parts'
import { Btn, Sheet } from '../ui/kit'
import { openRun } from '../activity/openRun'
import { devtestLine } from './devtestLine'
import { timeAgo } from '../../lib/time'

export const Report = ({ job, jobs, project, title = 'Test on demo', saved }: { job: JobView; jobs: JobView[]; project: string; title?: string; saved: () => Promise<void> }) => {
  const [creating, setCreating] = useState(false)
  const stored = useResource<{ marks: DevtestQuestionMark[]; prs: Record<string, PrStateName> }>(`/devtest-questions?ticket=${encodeURIComponent(project)}`)
  const report = parseDevtest(job.result)
  if (!report) return null
  const dismissed = job.dismissed ?? []
  const bugs = report.bugs.map((bug) => ({ bug, outcome: bugOutcome(bug.title, dismissed, jobs) }))
  const settled = (title: string) => isSettled(stored.data?.marks.find((mark) => mark.job === job.id && mark.question === title), (pr) => stored.data?.prs[pr] ?? null)
  const open = bugs.filter(({ bug, outcome }) => (outcome.state === 'none' || outcome.state === 'failed') && !settled(bug.title))
  const create = async () => {
    for (const { bug } of open) await requestJob(project, ticketRequest(bug, undefined, job.id))
    setCreating(false)
    await saved()
  }
  return (
    <section id="report" aria-label="Report of the test on demo" className="sf-item-part">
      <div className="sf-section-head">
        <button type="button" className="sf-btn ghost sf-flush sf-devtest-line" title="Open the run: test cases, setup and Claude's full answer" onClick={() => openRun(`job:${job.id}`)}>
          {devtestLine({ title, passed: report.passed, failed: report.failed, bugs: report.bugs.length, questions: report.questions.length, ago: timeAgo(job.finishedAt ?? job.createdAt) })}
        </button>
        <div className="sf-right">
          {open.length > 0 && (
            <Btn title="The bugs are in Waiting on you, each with its screenshots on its own page" onClick={() => setCreating(true)}>
              Create {open.length} ticket{open.length === 1 ? '' : 's'}…
            </Btn>
          )}
          {!isShortFormat(report) && job.sessionId && (
            <Btn look="ghost" title="Claude writes this report again, short and plain. It does not test again." onClick={() => tried(() => rewriteDevtest(job.id), 'Claude writes the report again. It shows here when it is ready.').then(saved)}>
              Write it shorter
            </Btn>
          )}
          <Btn look="ghost" onClick={() => openRun(`job:${job.id}`)}>
            Details
          </Btn>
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
