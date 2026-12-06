import { activeRuns, currentRun } from './claude.ts'
import { jobAgents } from './jobs.ts'
import { listWork } from './work.ts'
import { agentCounts, describeRun } from '../src/hub/agentsView.ts'

const ACTIVITY = 140

const lastActivity = (key: string): string => {
  const last = (currentRun(key)?.events ?? []).filter((event) => event.t === 'tool' || event.t === 'text').at(-1)
  return last ? last.text.replace(/\s+/g, ' ').trim().slice(0, ACTIVITY) : ''
}

export const listAgents = async () => {
  const [jobs, { items }] = await Promise.all([jobAgents(), listWork()])
  const workTitles = Object.fromEntries(items.map((item) => [item.id, item.title]))
  const runs = activeRuns()
    .filter((run) => !run.key.startsWith('job:'))
    .map((run) => ({ ...run, sessionId: currentRun(run.key)?.sessionId ?? null }))
  const continued = new Map(runs.filter((run) => run.sessionId).map((run) => [run.sessionId, run]))
  const fromJobs = jobs.jobs.map((job) => {
    const run = job.sessionId ? continued.get(job.sessionId) : undefined
    if (!run || job.state === 'running' || job.state === 'queued') return { ...job, continuedIn: null }
    const where = describeRun(run.key, run.kind, workTitles)
    return { ...job, state: 'running' as const, activity: lastActivity(run.key), startedAt: run.startedAt, continuedIn: { label: `${where.title} on ${where.subject}`, href: where.href } }
  })
  const claimed = new Set(fromJobs.flatMap((job) => (job.continuedIn && job.sessionId ? [job.sessionId] : [])))
  const others = runs
    .filter((run) => !run.sessionId || !claimed.has(run.sessionId))
    .map((run) => {
      const where = describeRun(run.key, run.kind, workTitles)
      return {
        id: run.key,
        ticket: where.ticket ?? '',
        kind: run.kind,
        title: where.title,
        subject: where.subject,
        state: 'running' as const,
        createdAt: run.startedAt,
        startedAt: run.startedAt,
        finishedAt: null,
        steps: null,
        activity: lastActivity(run.key),
        summary: '',
        prUrl: null,
        hasSession: false,
        sessionId: run.sessionId,
        failure: '',
        seen: true,
        needsYou: false,
        href: where.href,
        continuedIn: null,
      }
    })
  const all = [...others, ...fromJobs]
  return { jobs: all, counts: agentCounts(all) }
}
