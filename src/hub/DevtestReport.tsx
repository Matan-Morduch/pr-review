import { useState } from 'react'
import { type JobView, rewriteDevtest } from '../api'
import { ActionButton } from '../components/ActionButton'
import { ClaudeText } from '../components/Markdown'
import { Group, Popup } from '../components/Popup'
import { AskAboutBug } from './AskAboutBug'
import { bugContext, bugMedia, bugOutcome, type DevtestBug, isShortFormat, type Media, parseDevtest, scoreLine, ticketRequest } from './devtest'
import { type JobRequest, readableAnswer } from './jobs'
import { Lightbox, MediaStrip, MediaThumb } from './MediaViewer'

interface Props {
  job: JobView
  jobs: JobView[]
  fullstack: string | null
  ask: (request: JobRequest) => unknown
  asked: (kind: string, subject: string) => boolean
  onDismiss: (title: string) => unknown
  onChanged?: () => void
  onOpenBug?: (index: number) => void
}

const AREA_TEXT = { backend: 'Backend', frontend: 'Frontend', unclear: 'Not sure where' } as const

type BugProps = Omit<Props, 'onChanged'> & { bug: DevtestBug }

const BugActions = ({ bug, job, jobs, fullstack, ask, asked, onDismiss }: BugProps) => {
  const outcome = bugOutcome(bug.title, job.dismissed ?? [], jobs)
  const busy = asked('ticket', ticketRequest(bug).subject)
  const fixLabel = bug.area === 'frontend' ? `Ticket + hand to ${fullstack ?? 'the fullstack developer'}` : 'Ticket + fix'
  const fixBlocked = bug.area === 'frontend' && !fullstack ? 'Choose the fullstack developer in the project settings first' : null
  const stop = (event: { stopPropagation: () => void }) => event.stopPropagation()
  const [writing, setWriting] = useState<'fix' | 'none' | null>(null)
  const [note, setNote] = useState('')
  const create = () => {
    if (writing === null) return
    const sent = ask(ticketRequest(bug, writing, job.id, note.trim()))
    setWriting(null)
    setNote('')
    return sent
  }
  if (outcome.state === 'creating')
    return (
      <span className="dt-status" onClick={stop}>
        <span className="spinner" /> Creating the ticket…
      </span>
    )
  if (outcome.state === 'created')
    return (
      <span className="dt-status" onClick={stop}>
        <a className="hub-code" href={outcome.url || undefined} target="_blank" rel="noreferrer">
          {outcome.id}
        </a>
        {outcome.then === 'fix' ? ' created, next step on the bug board' : ' created'}
      </span>
    )
  if (outcome.state === 'dismissed') return <span className="dt-status muted">Not a bug</span>
  if (writing !== null)
    return (
      <span className="dt-context" onClick={stop}>
        <textarea
          autoFocus
          value={note}
          rows={2}
          onChange={(event) => setNote(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) create()
            if (event.key === 'Escape') {
              event.stopPropagation()
              setWriting(null)
            }
          }}
          placeholder="Anything to add to the ticket? For example who reported it, a customer, how urgent, a link. Optional."
          aria-label="Context for the ticket"
        />
        <span className="dt-context-buttons">
          <button className="btn" onClick={() => setWriting(null)}>
            Cancel
          </button>
          <ActionButton className="btn btn-primary" disabled={busy} onClick={create} title="⌘↩">
            {writing === 'fix' ? fixLabel : 'Create ticket'}
          </ActionButton>
        </span>
      </span>
    )
  return (
    <span className="dt-actions ap-actions" onClick={stop}>
      {outcome.state === 'failed' && <span className="action-last-problem">Ticket failed. </span>}
      <button className="btn btn-primary" disabled={busy || fixBlocked !== null} title={fixBlocked ?? 'Creates the bug ticket with the pictures, then starts the next step. You can add context first'} onClick={() => setWriting('fix')}>
        {fixLabel}…
      </button>
      <button className="btn" disabled={busy} title="Creates the bug ticket with the pictures and stops there. You can add context first" onClick={() => setWriting('none')}>
        Create ticket…
      </button>
      <ActionButton className="btn" onClick={() => onDismiss(bug.title)} title="Hides it. Nothing is created">
        Not a bug
      </ActionButton>
    </span>
  )
}

export const BugPopup = (props: BugProps & { onClose: () => void }) => {
  const { bug, job, jobs, ask, onClose } = props
  const media = bugMedia(bug)
  const [viewing, setViewing] = useState<number | null>(null)
  const openFile = (file: string) => setViewing(Math.max(0, media.findIndex((entry) => entry.file === file)))
  return (
    <Popup
      title={bug.summary || bug.title}
      subtitle={bug.summary ? bug.title : undefined}
      kicker={
        <>
          <span className="ap-tag">{AREA_TEXT[bug.area]}</span>
          {!bug.sure && <span className="ap-tag ap-tag-orange">Claude is not sure</span>}
        </>
      }
      onClose={onClose}
      foot={<BugActions {...props} />}
    >
      {media.length > 0 && (
        <Group className="ap-gallery">
          {media.map((entry, position) => (
            <figure key={entry.file} className="ap-figure">
              <MediaThumb jobId={job.id} media={entry} size="large" onOpen={() => setViewing(position)} />
              {entry.caption && <figcaption>{entry.caption}</figcaption>}
            </figure>
          ))}
        </Group>
      )}
      {(bug.actual || bug.expected) && (
        <div className="ap-compare">
          {bug.actual && (
            <div className="ap-group ap-compare-card">
              <span className="ap-icon ap-icon-red" aria-hidden="true">
                ✕
              </span>
              <div>
                <div className="ap-compare-label ap-red">What the user sees</div>
                <div>{bug.actual}</div>
              </div>
            </div>
          )}
          {bug.expected && (
            <div className="ap-group ap-compare-card">
              <span className="ap-icon ap-icon-green" aria-hidden="true">
                ✓
              </span>
              <div>
                <div className="ap-compare-label ap-green">What should happen</div>
                <div>{bug.expected}</div>
              </div>
            </div>
          )}
        </div>
      )}
      {bug.why && (
        <Group title="Why it happens" className="ap-why">
          {bug.why}
        </Group>
      )}
      {bug.steps.length > 0 ? (
        <Group title="Steps to reproduce" className="ap-list">
          {bug.steps.map((step, position) => (
            <div key={position} className="ap-row">
              <span className="ap-num">{position + 1}</span>
              <span className="ap-row-text">{step.text}</span>
              {step.media && <MediaThumb jobId={job.id} media={{ file: step.media, caption: step.text }} onOpen={() => openFile(step.media)} />}
            </div>
          ))}
        </Group>
      ) : (
        bug.today && (
          <Group title="Steps to reproduce">
            <ClaudeText text={bug.today} />
          </Group>
        )
      )}
      {bug.dev && (
        <Group className="ap-list">
          <details className="ap-disclosure">
            <summary>For developers</summary>
            <div className="ap-dev">
              <ClaudeText text={bug.dev} />
            </div>
          </details>
        </Group>
      )}
      <Group title="Ask Claude">
        <AskAboutBug bug={bug.title} context={bugContext(bug, job.id)} jobs={jobs} ask={ask} />
      </Group>
      {viewing !== null && <Lightbox jobId={job.id} media={media} start={viewing} onClose={() => setViewing(null)} />}
    </Popup>
  )
}

const BugRow = (props: BugProps & { onOpen: () => void }) => {
  const { bug, job, onOpen } = props
  const media = bugMedia(bug)
  const first: Media | undefined = media[0]
  return (
    <div className={(job.dismissed ?? []).includes(bug.title) ? 'dt-row dt-row-dismissed' : 'dt-row'} role="button" tabIndex={0} onClick={onOpen} onKeyDown={(event) => event.key === 'Enter' && event.target === event.currentTarget && onOpen()} title="Open the whole story">
      <span className="dt-row-thumb">{first ? <MediaThumb jobId={job.id} media={first} onOpen={onOpen} /> : <span className="dt-row-nothumb" aria-hidden="true">!</span>}</span>
      <span className="dt-row-text">
        <span className="dt-row-title">{bug.summary || bug.title}</span>
        <span className="dt-row-meta">
          <span className={`dt-chip dt-chip-${bug.area}`}>{AREA_TEXT[bug.area]}</span>
          {!bug.sure && <span className="dt-chip dt-chip-unsure">not sure</span>}
          {media.length > 0 && (
            <span className="muted">
              {media.length} picture{media.length === 1 ? '' : 's'}
            </span>
          )}
          <span className="dt-row-open">Open ›</span>
        </span>
      </span>
      <BugActions {...props} />
    </div>
  )
}

export const DevtestReport = (props: Props) => {
  const { job, ask, asked, onChanged } = props
  const [opened, setOpened] = useState<string | null>(null)
  const [watching, setWatching] = useState(false)
  const [rewriting, setRewriting] = useState<string | null>(null)
  const report = parseDevtest(job.result)
  if (!report) return job.answer ? <ClaudeText text={readableAnswer(job.answer)} /> : <span className="muted">No answer yet.</span>
  const failed = report.cases.filter((entry) => !entry.passed)
  const passed = report.cases.filter((entry) => entry.passed)
  const askRequest = job.next.find((next) => next.kind === 'ask') ?? null
  const shownBugs = report.bugs.filter((bug) => !(job.dismissed ?? []).includes(bug.title))
  const hidden = report.bugs.length - shownBugs.length
  const openBug = report.bugs.find((bug) => bug.title === opened) ?? null
  const canRewrite = !isShortFormat(report) && Boolean(job.sessionId)
  return (
    <div className="dt-report">
      <div className="dt-score">
        <span className={report.failed > 0 || report.bugs.length > 0 ? 'dt-score-main dt-score-bad' : 'dt-score-main dt-score-good'}>{scoreLine(report)}</span>
        <span className="file-spacer" />
        {report.video && (
          <button className="btn" onClick={() => setWatching(true)}>
            ▶ Watch the run
          </button>
        )}
        {canRewrite && (
          <ActionButton
            className="btn"
            disabled={rewriting === 'sending'}
            title="Claude rewrites this report short and plain, with pictures when it still has them. It does not test again."
            onClick={() => {
              setRewriting('sending')
              return rewriteDevtest(job.id)
                .then(() => {
                  setRewriting(null)
                  onChanged?.()
                })
                .catch((failure: unknown) => setRewriting(failure instanceof Error ? failure.message : String(failure)))
            }}
          >
            {rewriting === 'sending' ? 'Asking Claude…' : 'Rewrite short'}
          </ActionButton>
        )}
        {report.runUrl && (
          <a className="btn" href={report.runUrl} target="_blank" rel="noreferrer">
            CI run
          </a>
        )}
      </div>
      {rewriting && rewriting !== 'sending' && <div className="banner banner-error">{rewriting}</div>}

      {shownBugs.length > 0 && (
        <section className="dt-section">
          <h4 className="dt-heading">Bugs · click one for the whole story</h4>
          <div className="dt-rows">
            {shownBugs.map((bug) => (
              <BugRow key={bug.title} {...props} bug={bug} onOpen={() => (props.onOpenBug ? props.onOpenBug(report.bugs.indexOf(bug)) : setOpened(bug.title))} />
            ))}
          </div>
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
            <ActionButton className="btn" disabled={asked(askRequest.kind, askRequest.subject)} onClick={() => ask(askRequest)} title="Posts each question as its own thread in the project's Slack channel">
              Ask in Slack
            </ActionButton>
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
                  <MediaStrip jobId={job.id} media={entry.media} limit={4} />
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

      {openBug && <BugPopup {...props} bug={openBug} onClose={() => setOpened(null)} />}
      {watching && report.video && <Lightbox jobId={job.id} media={[{ file: report.video, caption: 'The full run' }]} start={0} onClose={() => setWatching(false)} />}
    </div>
  )
}
