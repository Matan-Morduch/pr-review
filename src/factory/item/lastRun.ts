import type { JobView } from '../../api'
import { timeAgo } from '../../lib/time'
import { firstSentence } from '../../lib/firstSentence'

type Ran = Pick<JobView, 'kind' | 'subject' | 'state' | 'finishedAt' | 'createdAt' | 'summary'>

// Before you start a run again: is one going, and what did the last one say.
export const lastRun = (jobs: readonly Ran[], kind: JobView['kind'], subject: string, now = Date.now()): { running: boolean; text: string } => {
  const own = jobs.filter((job) => job.kind === kind && job.subject === subject)
  if (own.some((job) => job.state === 'queued' || job.state === 'running')) return { running: true, text: 'running now' }
  const last = own.at(-1)
  return { running: false, text: last ? [`last run ${timeAgo(last.finishedAt ?? last.createdAt, now)}`, firstSentence(last.summary)].filter(Boolean).join(': ') : 'never run' }
}
