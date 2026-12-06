import type { JobView } from '../api'
import { ClaudeText } from '../components/Markdown'
import { bugOutcome, type DevtestBug, parseDevtest, scoreLine, ticketRequest } from './devtest'
import { type JobRequest, readableAnswer } from './jobs'

interface Props {
  job: JobView
  jobs: JobView[]
  fullstack: string | null
  ask: (request: JobRequest) => void
  asked: (kind: string, subject: string) => boolean
  onDismiss: (title: string) => void
}

const AREA_TEXT = { backend: 'Backend', frontend: 'Frontend', unclear: 'Not sure where' } as const

const BugCard = ({ bug, job, jobs, fullstack, ask, asked, onDismiss }: Omit<Props, 'job'> & { bug: DevtestBug; job: JobView }) => {
  const outcome = bugOutcome(bug.title, job.dismissed ?? [], jobs)
  const busy = asked('ticket', ticketRequest(bug).subject)
  const fixLabel = bug.area === 'frontend' ? `Ticket + hand to ${fullstack ?? 'the fullstack developer'}` : 'Ticket + fix'
  const fixBlocked = bug.area === 'frontend' && !fullstack ? 'Choose the fullstack developer in the project settings first' : null
  return (
    <div className={outcome.state === 'dismissed' ? 'dt-bug dt-bug-dismissed' : 'dt-bug'}>
      <div className="dt-bug-head">
        <span className={`dt-chip dt-chip-${bug.area}`}>{AREA_TEXT[bug.area]}</span>
        {!bug.sure && <span className="dt-chip dt-chip-unsure">Claude is not sure</span>}
        <strong className="dt-bug-title">{bug.title}</strong>
      </div>
      {bug.today && (
        <div className="dt-bug-part">
          <div className="dt-label">What happens today</div>
          <ClaudeText text={bug.today} />
        </div>
      )}
      {bug.expected && (
        <div className="dt-bug-part">
          <div className="dt-label">What should happen</div>
          <ClaudeText text={bug.expected} />
        </div>
      )}
      {bug.evidence && (
        <details className="dt-evidence">
          <summary className="muted">Evidence</summary>
          <ClaudeText text={bug.evidence} />
        </details>
      )}
      <div className="automation-buttons">
        {outcome.state === 'none' && (
          <>
            <button className="btn btn-primary" disabled={busy || fixBlocked !== null} title={fixBlocked ?? 'Creates the bug ticket under the project, then starts the next step'} onClick={() => ask(ticketRequest(bug, 'fix'))}>
              {fixLabel}
            </button>
            <button className="btn" disabled={busy} title="Creates the bug ticket under the project and stops there" onClick={() => ask(ticketRequest(bug, 'none'))}>
              Create ticket
            </button>
            <button className="btn" onClick={() => onDismiss(bug.title)} title="Hides it. Nothing is created">
              Not a bug
            </button>
          </>
        )}
        {outcome.state === 'creating' && (
          <span className="dt-status">
            <span className="spinner" /> Creating the ticket…
          </span>
        )}
        {outcome.state === 'failed' && (
          <>
            <span className="dt-status action-last-problem">The ticket could not be created.</span>
            <button className="btn" disabled={busy} onClick={() => ask(ticketRequest(bug, 'fix'))}>
              Try again
            </button>
          </>
        )}
        {outcome.state === 'created' && (
          <span className="dt-status">
            Ticket{' '}
            <a className="hub-code" href={outcome.url || undefined} target="_blank" rel="noreferrer">
              {outcome.id}
            </a>
            {outcome.then === 'fix' ? ' created; the next step is on the bug board.' : ' created. It is on the bug board.'}
          </span>
        )}
        {outcome.state === 'dismissed' && <span className="dt-status muted">Marked as not a bug.</span>}
      </div>
    </div>
  )
}

export const DevtestReport = (props: Props) => {
  const { job, ask, asked } = props
  const report = parseDevtest(job.result)
  if (!report) return job.answer ? <ClaudeText text={readableAnswer(job.answer)} /> : <span className="muted">No answer yet.</span>
  const failed = report.cases.filter((entry) => !entry.passed)
  const passed = report.cases.filter((entry) => entry.passed)
  const askRequest = job.next.find((next) => next.kind === 'ask') ?? null
  const shownBugs = report.bugs.filter((bug) => !(job.dismissed ?? []).includes(bug.title))
  const hidden = report.bugs.length - shownBugs.length
  return (
    <div className="dt-report">
      <div className="dt-score">
        <span className={report.failed > 0 || report.bugs.length > 0 ? 'dt-score-main dt-score-bad' : 'dt-score-main dt-score-good'}>{scoreLine(report)}</span>
        {report.branch && <span className="muted"> · branch {report.branch}</span>}
        {report.runUrl && (
          <a className="dt-run" href={report.runUrl} target="_blank" rel="noreferrer">
            Open the CI run
          </a>
        )}
      </div>

      {shownBugs.length > 0 && (
        <section className="dt-section">
          <h4 className="dt-heading">Bugs</h4>
          {shownBugs.map((bug) => (
            <BugCard key={bug.title} {...props} bug={bug} />
          ))}
        </section>
      )}
      {hidden > 0 && <div className="muted dt-hidden">{hidden} marked as not a bug</div>}

      {report.questions.length > 0 && (
        <section className="dt-section">
          <h4 className="dt-heading">Questions for product</h4>
          <ol className="dt-questions">
            {report.questions.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ol>
          {askRequest && (
            <button className="btn" disabled={asked(askRequest.kind, askRequest.subject)} onClick={() => ask(askRequest)} title="Posts each question as its own thread in the project's Slack channel">
              Ask in Slack
            </button>
          )}
        </section>
      )}

      {report.cases.length > 0 && (
        <section className="dt-section">
          <h4 className="dt-heading">Test cases</h4>
          <ul className="dt-cases">
            {failed.map((entry) => (
              <li key={entry.id} className="dt-case dt-case-failed">
                <span className="dt-mark">✕</span>
                <span className="dt-case-id">{entry.id}</span>
                <span>
                  {entry.title}
                  {entry.note && <span className="dt-case-note"> · {entry.note}</span>}
                </span>
              </li>
            ))}
          </ul>
          {passed.length > 0 && (
            <details className="dt-passed">
              <summary className="muted">{passed.length} passed</summary>
              <ul className="dt-cases">
                {passed.map((entry) => (
                  <li key={entry.id} className="dt-case">
                    <span className="dt-mark">✓</span>
                    <span className="dt-case-id">{entry.id}</span>
                    <span>{entry.title}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      <details className="dt-details">
        <summary className="muted">Details: setup and Claude's full answer</summary>
        {report.setup && <ClaudeText text={report.setup} />}
        {job.answer && <ClaudeText text={readableAnswer(job.answer)} />}
      </details>
    </div>
  )
}
