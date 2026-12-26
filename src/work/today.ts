import type { HubPr, HubProject } from '../hub/hub'
import { STATUS_ACTION } from '../hub/hub'

export interface QueueEntry {
  owner: string
  repo: string
  number: number
  title: string
  state: 'queued' | 'merged' | 'stopped'
  note: string
  needsYou: boolean
}

export interface ActiveRun {
  key: string
  kind: string
  startedAt: string
}

export interface NeedsYou {
  key: string
  what: string
  title: string
  detail: string
  href: string
  action: string
  at: string
}

export interface Today {
  onTheirWay: QueueEntry[]
  readyToReview: { pr: HubPr; project: string; action: string }[]
  working: { label: string; detail: string; startedAt: string }[]
  doneToday: number
}

const RUN_LABEL: Record<string, string> = {
  review: 'Review',
  order: 'Review order',
  explain: 'Explanation',
  evidence: 'Walkthrough from the tests',
  orchestrator: 'Orchestrator',
  improve: 'Feedback review',
  'work-alerts': 'Reading the alert channels',
}

const runLabel = (run: ActiveRun) => {
  if (run.kind.startsWith('work:')) return `Work step: ${run.kind.slice(5)}`
  if (run.kind.startsWith('job:')) return `Job: ${run.kind.slice(4)}`
  return RUN_LABEL[run.kind] ?? run.kind
}

export const buildToday = (projects: readonly HubProject[], queue: readonly QueueEntry[], runs: readonly ActiveRun[], now: Date): Today => {
  const prs = projects.flatMap((project) => project.prs.map((pr) => ({ pr, project: project.ticket })))
  const day = now.toISOString().slice(0, 10)
  return {
    onTheirWay: queue.filter((entry) => entry.state === 'queued' && !entry.needsYou),
    readyToReview: prs.filter(({ pr }) => pr.status === 'ready' || pr.status === 'review').map(({ pr, project }) => ({ pr, project, action: STATUS_ACTION[pr.status] ?? 'Open' })),
    working: runs.map((run) => ({ label: runLabel(run), detail: run.key, startedAt: run.startedAt })),
    doneToday: prs.filter(({ pr }) => pr.state === 'merged' && pr.mergedAt?.slice(0, 10) === day).length,
  }
}
