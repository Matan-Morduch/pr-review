import { type ReactNode, useEffect } from 'react'
import type { JobView } from '../api'
import { ActionButton } from '../components/ActionButton'
import { ClaudeText } from '../components/Markdown'
import { timeAgo } from '../lib/time'
import { useLockScroll } from '../lib/useLockScroll'
import { jobsOfBug } from './automation'
import { BugChat } from './BugChat'
import { jobMedia } from './devtest'
import { MediaStrip } from './MediaViewer'
import { useBugDetail } from './bugDetail'
import { JOB_TITLE, readableAnswer } from './jobs'

const initials = (name: string) =>
  name
    .split(/[\s.@]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('')

interface Props {
  id: string
  project: string | null
  title?: string
  jobs: JobView[]
  status?: ReactNode
  onSeen?: (job: JobView) => unknown
  onClose: () => void
}

export const BugSheet = ({ id, project, title, jobs, status, onSeen, onClose }: Props) => {
  const loaded = useBugDetail(id)
  useLockScroll(true)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const bug = loaded.state === 'ready' ? loaded.bug : null
  const runs = jobsOfBug(id, jobs)
    .filter((job) => job.kind !== 'chat' && (job.state === 'done' || job.state === 'failed'))
    .reverse()
  return (
    <div className="dialog-backdrop sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={`Bug ${id}`} onClick={(event) => event.stopPropagation()}>
        <header className="sheet-head">
          <div className="sheet-head-text">
            <div className="sheet-meta">
              <span className="sheet-id">{id}</span>
              {bug && <span className="sheet-pill">{bug.state}</span>}
              {bug && (
                <span className="muted">
                  {bug.assignee ?? 'nobody assigned'}
                  {bug.creator ? ` · reported by ${bug.creator}` : ''}
                </span>
              )}
            </div>
            <h2 className="sheet-title">{title ?? bug?.title ?? id}</h2>
          </div>
          <div className="sheet-tools">
            {bug && (
              <a className="btn" href={bug.url} target="_blank" rel="noreferrer">
                Open in Linear
              </a>
            )}
            <button className="sheet-close" onClick={onClose} aria-label="Close" title="Close (Esc)">
              ×
            </button>
          </div>
        </header>
        <div className="sheet-body">
          <div className="sheet-column">
            {status && (
              <section>
                <h3 className="sheet-label">Where it stands</h3>
                <div className="sheet-card sheet-status">{status}</div>
              </section>
            )}
            {runs.length > 0 && (
              <section>
                <h3 className="sheet-label">What Claude did</h3>
                <div className="sheet-card sheet-group">
                  {runs.map((job) => (
                    <details className="sheet-run" key={job.id}>
                      <summary>
                        <span className={job.state === 'failed' ? 'sheet-dot sheet-dot-failed' : 'sheet-dot'} />
                        <span className="sheet-run-text">
                          <span className="sheet-run-head">
                            <strong>{JOB_TITLE[job.kind]}</strong>
                            <span className="muted">{timeAgo(job.finishedAt ?? job.createdAt)}</span>
                          </span>
                          <span className={job.state === 'failed' ? 'sheet-run-summary hub-text-changed' : 'sheet-run-summary'}>{job.summary}</span>
                        </span>
                        <span className="sheet-chevron" aria-hidden="true">
                          ›
                        </span>
                      </summary>
                      <div className="sheet-run-body sheet-prose">
                        {job.needsYou && onSeen && (
                          <ActionButton className="btn" onClick={() => onSeen(job)}>
                            Mark as seen
                          </ActionButton>
                        )}
                        <MediaStrip jobId={job.id} media={jobMedia(job.result)} />
                        {job.answer ? <ClaudeText text={readableAnswer(job.answer)} /> : <span className="muted">No answer.</span>}
                      </div>
                    </details>
                  ))}
                </div>
              </section>
            )}
            <section>
              <h3 className="sheet-label">Ticket</h3>
              <div className="sheet-card sheet-prose">
                {loaded.state === 'loading' && (
                  <p className="muted">
                    <span className="spinner" />
                    Loading the ticket from Linear…
                  </p>
                )}
                {loaded.state === 'failed' && <p className="hub-text-changed">Could not load the ticket from Linear: {loaded.reason}</p>}
                {loaded.state === 'ready' && bug === null && <p className="muted">Linear is not connected, or the ticket is gone.</p>}
                {bug && (bug.description.trim() ? <ClaudeText text={bug.description} /> : <p className="muted">The ticket has no description.</p>)}
              </div>
            </section>
            {bug && (
              <section>
                <h3 className="sheet-label">Comments · {bug.comments.length}</h3>
                {bug.comments.length === 0 && <div className="sheet-card muted">No comments on the ticket.</div>}
                {bug.comments.map((comment) => (
                  <div className={comment.replyTo ? 'sheet-comment sheet-comment-reply' : 'sheet-comment'} key={comment.id}>
                    <span className="sheet-avatar" aria-hidden="true">
                      {initials(comment.author)}
                    </span>
                    <div className="sheet-card sheet-prose">
                      <div className="sheet-comment-head">
                        <strong>{comment.author}</strong>
                        <span className="muted">{timeAgo(comment.at)}</span>
                      </div>
                      <ClaudeText text={comment.body} />
                    </div>
                  </div>
                ))}
              </section>
            )}
          </div>
        </div>
        {project && <BugChat project={project} bugId={id} />}
      </div>
    </div>
  )
}
