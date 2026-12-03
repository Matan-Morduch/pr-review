import { useEffect, useState } from 'react'
import { fetchJobs, type JobView } from '../api'
import { ClaudeText } from '../components/Markdown'
import { timeAgo } from '../lib/time'
import { jobsOfBug } from './automation'
import { useLockScroll } from '../lib/useLockScroll'
import { BugChat } from './BugChat'
import { BugTicketText } from './BugTicketText'
import { JOB_TITLE } from './jobs'

export const TicketDialog = ({ id, project, onClose }: { id: string; project: string | null; onClose: () => void }) => {
  const [jobs, setJobs] = useState<JobView[]>([])
  useLockScroll(true)
  useEffect(() => {
    if (!project) return
    let current = true
    fetchJobs(project)
      .then((answer) => current && setJobs(answer.jobs))
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [project])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const runs = jobsOfBug(id, jobs)
    .filter((job) => job.kind !== 'chat' && (job.state === 'done' || job.state === 'failed'))
    .reverse()
  return (
    <div className="dialog-backdrop bug-dialog-backdrop" onClick={onClose}>
      <div className="dialog bug-dialog" role="dialog" aria-label={`Ticket ${id}`} onClick={(event) => event.stopPropagation()}>
        <header className="dialog-head">
          <span className="hub-code">{id}</span>
          <span className="file-spacer" />
          {project && (
            <a className="btn" href={`?project=${encodeURIComponent(project)}`}>
              Open the board
            </a>
          )}
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </header>
        <div className="bug-dialog-body">
          {runs.map((job) => (
            <details className="bug-dialog-run" key={job.id}>
              <summary>
                <span className="bug-dialog-run-head">
                  <strong>{JOB_TITLE[job.kind]}</strong>
                  <span className="muted">
                    {timeAgo(job.finishedAt ?? job.createdAt)} · {job.by === 'app' ? 'started by the app' : 'started by you'} · click to read it all
                  </span>
                </span>
                <span className={job.state === 'failed' ? 'hub-text-changed' : undefined}>{job.summary}</span>
              </summary>
              {job.answer ? <ClaudeText text={job.answer} /> : <span className="muted">No answer.</span>}
            </details>
          ))}
          <BugTicketText id={id} withTitle />
        </div>
        {project && <BugChat project={project} bugId={id} />}
      </div>
    </div>
  )
}
