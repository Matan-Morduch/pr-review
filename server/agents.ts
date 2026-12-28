import { activityWords } from '../src/lib/plainRun.ts'
import { activeRuns, currentRun } from './claude.ts'
import { jobAgents } from './jobs.ts'
import { listWork } from './work.ts'
import { agentCounts, describeRun, shownAgents } from '../src/hub/agentsView.ts'
import { reachedSteps, stepsView, withStepLinks } from '../src/hub/agentSteps.ts'
import { E2E_REPO, isE2eKind } from '../src/hub/featureE2e.ts'
import { taskSteps } from '../src/work/task.ts'
import { shownHub } from './hub.ts'
import { herdrAgents } from './herdrAgents.ts'
import { allMachines } from './machines.ts'
import { machineOfHost } from '../src/hub/agentMachines.ts'
import { hostname } from 'node:os'

const DEFAULT_REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'

const ACTIVITY = 140

const lastActivity = (key: string): string => {
  const last = (currentRun(key)?.events ?? []).filter((event) => event.t === 'tool' || event.t === 'text').at(-1)
  return last ? activityWords(last).replace(/\s+/g, ' ').trim().slice(0, ACTIVITY) : ''
}

export const listAgents = async (all = false) => {
  const [jobs, { items }, hub, sessions, machines] = await Promise.all([jobAgents(), listWork(), shownHub(), herdrAgents(), allMachines()])
  const machineOfRun = (key: string | undefined) => {
    const run = key ? activeRuns().find((active) => active.key === key) : undefined
    return run ? machineOfHost(run.host, machines, hostname()) : null
  }
  const workTitles = Object.fromEntries(items.map((item) => [item.id, item.title]))
  const runs = activeRuns()
    .filter((run) => !run.key.startsWith('job:'))
    .map((run) => ({ ...run, sessionId: currentRun(run.key)?.sessionId ?? null }))
  const continued = new Map(runs.filter((run) => run.sessionId).map((run) => [run.sessionId, run]))
  const fromJobs = jobs.jobs.map((job) => {
    const run = job.sessionId ? continued.get(job.sessionId) : undefined
    if (!run || job.state === 'running' || job.state === 'queued') return { ...job, continuedIn: null, machine: machineOfRun(`job:${job.id}`) }
    const where = describeRun(run.key, run.kind, workTitles)
    return { ...job, state: 'running' as const, steps: stepsView(job.kind, job.reached, 'running', true), activity: lastActivity(run.key), startedAt: run.startedAt, continuedIn: { label: `${where.title} on ${where.subject}`, href: where.href }, machine: machineOfRun(run.key) }
  })
  const linearBase = (hub.projects.map((project) => /^(https:\/\/linear\.app\/[^/]+\/issue\/)/.exec(project.url)?.[1]).find(Boolean) ?? null)
  const repoOf = (ticket: string) => hub.projects.find((project) => project.ticket === ticket)?.prs[0]?.repo ?? DEFAULT_REPO
  const linked = fromJobs.map((job) => ({ ...job, steps: job.steps ? withStepLinks(job.steps, linearBase, isE2eKind(job.kind) ? E2E_REPO : repoOf(job.ticket)) : null }))
  const claimed = new Set(linked.flatMap((job) => (job.continuedIn && job.sessionId ? [job.sessionId] : [])))
  const tasks = new Map(items.filter((item) => item.task).map((item) => [item.id, item.task]))
  const taskStepsOf = (key: string) => {
    const task = tasks.get(/^work:(w-[a-z0-9]+)$/.exec(key)?.[1] ?? '')
    if (!task) return null
    const live = reachedSteps((currentRun(key)?.events ?? []).filter((event) => event.t === 'text').map((event) => event.text))
    return taskSteps(task.plan, { ...task.reached, ...live }, 'running', null).map((step) => ({ ...step, state: step.state === 'waiting' ? ('next' as const) : step.state }))
  }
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
        steps: run.kind === 'work:task-run' ? taskStepsOf(run.key) : null,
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
        machine: machineOfHost(run.host, machines, hostname()),
      }
    })
  const found = [...others, ...sessions, ...linked]
  const shown = all ? found : shownAgents(found)
  return { jobs: shown, counts: agentCounts(shown) }
}
