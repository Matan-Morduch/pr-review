import { isChatAbout, type Job, keepsSession, laneOf } from './jobs'

const holdsSession = (job: Job): boolean => Boolean(job.sessionId) && job.state !== 'failed' && job.state !== 'queued'

const ownTurns = (bug: string, jobs: readonly Job[]): Job[] => jobs.filter((job) => laneOf(job) === bug && keepsSession(job.kind) && holdsSession(job))

export type BugSession = 'worked' | 'talked' | 'none'

export const bugSessionOf = (bug: string, jobs: readonly Job[]): BugSession => {
  const own = ownTurns(bug, jobs)
  return own.some((job) => job.kind !== 'chat') ? 'worked' : own.length > 0 ? 'talked' : 'none'
}

export const sideJobOf = (bug: string, jobs: readonly Job[]): string | null => {
  const own = ownTurns(bug, jobs)
  const turns = own.length > 0 ? own : jobs.filter((job) => isChatAbout(bug, job) && holdsSession(job))
  const latest = turns.at(-1)
  return turns.find((job) => job.sessionId === latest?.sessionId)?.id ?? null
}
