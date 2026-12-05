import type { HubPr, HubProject } from '../hub/hub'
import { STATUS_ACTION } from '../hub/hub'
import { type WorkItem, titleOf } from './work'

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

export type TodayWork = Pick<WorkItem, 'id' | 'kind' | 'title' | 'ticket' | 'notes' | 'links' | 'stage' | 'questions' | 'answers' | 'alert' | 'step' | 'updatedAt'> & { running: boolean; teamRunning: boolean }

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
  needsYou: NeedsYou[]
  onTheirWay: QueueEntry[]
  readyToReview: { pr: HubPr; project: string; action: string }[]
  working: { label: string; detail: string; startedAt: string }[]
  doneToday: number
}

const prHref = (pr: Pick<HubPr, 'repo' | 'number'>) => `?pr=${encodeURIComponent(`${pr.repo}#${pr.number}`)}`

const RUN_LABEL: Record<string, string> = {
  review: 'Review',
  order: 'Review order',
  explain: 'Explanation',
  orchestrator: 'Orchestrator',
  improve: 'Feedback review',
  'work-alerts': 'Reading the alert channels',
}

const runLabel = (run: ActiveRun) => {
  if (run.kind.startsWith('work:')) return `Work step: ${run.kind.slice(5)}`
  if (run.kind.startsWith('job:')) return `Job: ${run.kind.slice(4)}`
  return RUN_LABEL[run.kind] ?? run.kind
}

const workNeedsYou = (item: TodayWork): NeedsYou | null => {
  if (item.running || item.teamRunning) return null
  const href = `?work=${item.id}`
  const title = titleOf(item)
  const at = item.updatedAt
  if (item.step?.status === 'error') return { key: `work:${item.id}`, what: 'A step stopped', title, detail: item.step.name, href, action: 'Open', at }
  const open = item.questions.filter((question) => !item.answers.some((answer) => answer.id === question.id)).length
  if (item.kind === 'ticket' && item.stage === 'clarify' && open > 0) return { key: `work:${item.id}`, what: 'Questions for you', title, detail: `${open} open`, href, action: 'Answer', at }
  if (item.kind === 'alert' && item.alert && item.stage === 'assess') return { key: `work:${item.id}`, what: 'Alert investigated', title, detail: item.alert.summary, href, action: 'Pick next step', at }
  return null
}

export const buildToday = (projects: readonly HubProject[], queue: readonly QueueEntry[], runs: readonly ActiveRun[], work: readonly TodayWork[], now: Date): Today => {
  const prs = projects.flatMap((project) => project.prs.map((pr) => ({ pr, project: project.ticket })))
  const needsYou: NeedsYou[] = [
    ...queue
      .filter((entry) => entry.state === 'stopped' || entry.needsYou)
      .map((entry) => ({ key: `merge:${entry.number}`, what: entry.state === 'stopped' ? 'Merge stopped' : 'Merge waits for you', title: entry.title, detail: entry.note, href: prHref({ repo: `${entry.owner}/${entry.repo}`, number: entry.number }), action: 'Open', at: '' })),
    ...prs
      .filter(({ pr }) => pr.status === 'changed' || pr.status === 'asks')
      .map(({ pr }) => ({ key: `pr:${pr.number}`, what: pr.status === 'changed' ? 'Changed since approval' : 'Claude waits for your answer', title: pr.title, detail: pr.detail, href: prHref(pr), action: STATUS_ACTION[pr.status] ?? 'Open', at: '' })),
    ...work.map(workNeedsYou).filter((entry): entry is NeedsYou => entry !== null),
  ]
  const seen = new Set<string>()
  const day = now.toISOString().slice(0, 10)
  return {
    needsYou: needsYou.filter((entry) => (seen.has(entry.key) ? false : (seen.add(entry.key), true))),
    onTheirWay: queue.filter((entry) => entry.state === 'queued' && !entry.needsYou),
    readyToReview: prs.filter(({ pr }) => pr.status === 'ready' || pr.status === 'review').map(({ pr, project }) => ({ pr, project, action: STATUS_ACTION[pr.status] ?? 'Open' })),
    working: runs.map((run) => ({ label: runLabel(run), detail: run.key, startedAt: run.startedAt })),
    doneToday: prs.filter(({ pr }) => pr.state === 'merged' && pr.mergedAt?.slice(0, 10) === day).length,
  }
}
