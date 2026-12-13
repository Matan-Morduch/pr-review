import type { Job, JobKind } from './jobs'

// Autopilot reads from these whether something was done already. If the last one went away, it would do that again.
const SAYS_DONE: ReadonlySet<JobKind> = new Set(['investigate', 'fix', 'handover', 'verify', 'ticket', 'devtest', 'revert'])
const OLD_ANSWER = 2000

const what = (job: Job) => `${job.ticket} ${job.kind} ${job.subject}`

export const keptJobs = (jobs: readonly Job[], max: number): Job[] => {
  if (jobs.length <= max) return [...jobs]
  const recent = jobs.slice(-max)
  const seen = new Set(recent.map(what))
  const older: Job[] = []
  for (const job of jobs.slice(0, -max).reverse()) {
    const unfinished = job.state === 'queued' || job.state === 'running'
    if (!unfinished && (!SAYS_DONE.has(job.kind) || seen.has(what(job)))) continue
    seen.add(what(job))
    older.unshift(job.answer && job.answer.length > OLD_ANSWER ? { ...job, answer: job.answer.slice(0, OLD_ANSWER) } : job)
  }
  return [...older, ...recent]
}
