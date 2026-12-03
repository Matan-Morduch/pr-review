import { useEffect, useState } from 'react'
import { fetchJobs, type JobView } from '../api'
import { BugSheet } from './BugSheet'

export const TicketDialog = ({ id, project, onClose }: { id: string; project: string | null; onClose: () => void }) => {
  const [jobs, setJobs] = useState<JobView[]>([])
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
  return (
    <BugSheet
      id={id}
      project={project}
      jobs={jobs}
      onClose={onClose}
      status={
        project ? (
          <a className="btn" href={`?project=${encodeURIComponent(project)}`}>
            Open the board of {project}
          </a>
        ) : undefined
      }
    />
  )
}
