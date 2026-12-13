import type { Job, JobRequest } from './jobs'

type Holds = Record<string, string>

const bugsOf = (bugs: string | undefined): string[] => (bugs ?? '').split(/[\s,]+/).filter(Boolean)

const notesOf = (request: Pick<JobRequest, 'input'>, holds: Holds): string[] => bugsOf(request.input.bugs).flatMap((bug) => (holds[bug] ? [holds[bug]] : []))

export const isHeld = (check: Pick<JobRequest, 'input'>, holds: Holds): boolean => notesOf(check, holds).length > 0

export const withCurrentHold = (request: JobRequest, holds: Holds): JobRequest => {
  if (request.kind !== 'verify') return request
  const { hold: _before, ...input } = request.input
  const notes = notesOf(request, holds)
  return { ...request, input: notes.length > 0 ? { ...input, hold: notes.join('; ') } : input }
}

export const holdRechecks = (jobs: readonly Job[], holds: Holds, endedAt: Readonly<Record<string, string>>, openBugs: ReadonlySet<string>): JobRequest[] => {
  const latest = new Map<string, Job>()
  for (const [bug, at] of Object.entries(endedAt)) {
    const check = openBugs.has(bug) ? jobs.findLast((job) => job.kind === 'verify' && bugsOf(job.input.bugs).includes(bug)) : undefined
    if (check && (check.state === 'done' || check.state === 'failed') && check.createdAt < at && !isHeld(check, holds)) latest.set(check.subject, check)
  }
  return [...latest.values()].map(({ subject, input: { hold: _hold, rolloutTry: _try, ...input } }) => ({ kind: 'verify', subject, input }))
}
