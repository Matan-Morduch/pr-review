import type { BugTicket, ProjectSettings, Rollout } from '../hub/automation'
import { type BugCard, bugCard, type PrStates } from '../hub/automation'
import { parseDevtest, type DevtestBug, bugOutcome } from '../hub/devtest'
import type { PreviewFact } from '../hub/autoPreview'
import type { HubProject, HubTicket } from '../hub/hub'
import type { Improvement } from '../hub/improvements'
import type { Job } from '../hub/jobs'
import type { OpenQuestion } from '../hub/openQuestions'
import type { DevtestQuestionMark } from '../hub/devtestQuestions'
import { isSettled, settledWords } from '../hub/testSettled'
import type { MachineLoad } from '../hub/machinePick'
import type { TerminalReading } from '../hub/terminals'
import type { Wait } from '../hub/waits'
import type { AlertEntry, WorkItem } from '../work/work'
import { fixTicketOf } from '../work/work'
import { type IdSources, type ItemIds, itemIds, prId } from './ids'
import { type PrStateName, stateOfPr } from './outsidePrs'
import type { PrFacts, QueueFact } from './stage'

export type WorkFacts = WorkItem & { running: boolean; teamRunning: boolean; machineName: string; sessionsOpening: string[]; buildStarting?: boolean; alertFrom?: { escalation: boolean } }

export interface ProjectFacts {
  settings: ProjectSettings
  bugs: BugTicket[]
  known: Record<string, { firstSeenAt: string; seenAt: string | null }>
  holds: Record<string, string>
}

// What the app itself remembers about an item: only what no older file can hold.
export interface Handed {
  to: string
  at: string
  // Read from Linear and GitHub every half hour.
  ticket?: { id: string; state: string; stateType: string }
  pr?: { repo: string; number: number; state: 'open' | 'closed' | 'merged' }
}

export interface ItemMarks {
  archived: Record<string, string>
  holds: Record<string, { why: string; at: string }>
  // A bug handed to a teammate before any project knew it.
  handed: Record<string, Handed>
  // What you ticked on a Close sheet of an item without its own file.
  ticks: Record<string, string[]>
  // How it ended, as you picked on the Close sheet.
  outcomes: Record<string, string>
  // Items whose dev test on demo you skipped, so Close comes without it.
  skippedChecks?: Record<string, string>
  // Why you skipped it, by the same key.
  skipNotes?: Record<string, string>
  // Check the whole feature on demo, On or Off, as you chose it per feature.
  featureChecks?: Record<string, { on: boolean; at: string; why: string }>
}
export const NO_MARKS: ItemMarks = { archived: {}, holds: {}, handed: {}, ticks: {}, outcomes: {} }

export interface World {
  now: number
  viewer: string
  projects: HubProject[]
  work: WorkFacts[]
  jobs: Job[]
  queue: (QueueFact & { key: string; number: number })[]
  rollouts: Rollout[]
  automation: Record<string, ProjectFacts>
  waits: Wait[]
  improvements: Record<string, Improvement[]>
  alerts: AlertEntry[]
  machines: Record<string, string>
  marks: ItemMarks
  // Why nothing starts by itself now.
  halted: 'paused' | null
  // Machines that do not answer, and the machine of each feature.
  down?: readonly { id: string; name: string }[]
  // Closed features that a later bug brought back, by ticket.
  reopened?: Readonly<Record<string, { by: string; isBug: boolean; text: string; at: string }>>
  // Updates of a stack that stopped on a conflict, by pr:owner/repo#n.
  updatesStopped?: Readonly<Record<string, string>>
  // Pull requests of no project, by owner/repo#n: see `outsidePrs`.
  prStates?: Readonly<Record<string, PrStateName>>
  places?: { features: Record<string, string>; usual: string }
  // What the leads asked you, of every project.
  questions?: readonly OpenQuestion[]
  // The dev test questions you answered, skipped or asked product about.
  devtestQuestions?: readonly DevtestQuestionMark[]
  // Autopilot's level for the check on demo, by project.
  checkDemo?: Readonly<Record<string, 'self' | 'ask' | 'never'>>
  // Autopilot's level for restacking a PR whose parent merged, by project.
  restack?: Readonly<Record<string, 'self' | 'ask' | 'never'>>
  // The test on its preview, of PRs you have not started to review, by pr:owner/repo#n.
  previewTests?: Readonly<Record<string, PreviewFact>>
  // Claude in the terminals of the machines; missing while nobody looked lately.
  terminals?: TerminalReading
  // What the machines said last, while a session waits for room.
  loads?: readonly MachineLoad[]
}

export const EMPTY_WORLD: World = { now: 0, viewer: '', projects: [], work: [], jobs: [], queue: [], rollouts: [], automation: {}, waits: [], improvements: {}, alerts: [], machines: {}, marks: NO_MARKS, halted: null }

export interface DevtestFinding {
  job: Job
  index: number
  bug: DevtestBug
  ticket: string | null
  dismissed: boolean
  // Claude on the project said it is settled: in which words, and by which pull request.
  settled: { words: string; pr: number | null; merged: boolean } | null
}

export const isFeatureDevtest = (job: Job) => job.kind === 'devtest' && !job.input.scope

export const lastDevtest = (world: World, project: string): Job | null => world.jobs.findLast((job) => job.ticket === project && isFeatureDevtest(job) && !job.stopped) ?? null

// A test of the whole feature that started later is the one that checks the fixes.
export const isTesting = (jobs: readonly Job[], project: string): boolean => jobs.some((job) => job.ticket === project && isFeatureDevtest(job) && (job.state === 'queued' || job.state === 'running'))

export const findingsOf = (world: World, job: Job): DevtestFinding[] => {
  const jobs = world.jobs.filter((candidate) => candidate.ticket === job.ticket)
  const stateOf = (pr: number) => stateOfPr(world, pr)
  return (parseDevtest(job.result)?.bugs ?? []).map((bug, index) => {
    const mark = world.devtestQuestions?.find((known) => known.job === job.id && known.question === bug.title)
    const outcome = bugOutcome(bug.title, job.dismissed ?? [], jobs)
    return { job, index, bug, ticket: outcome.state === 'created' ? outcome.id : null, dismissed: outcome.state === 'dismissed', settled: mark && isSettled(mark, stateOf) ? { words: settledWords(mark, stateOf, isTesting(world.jobs, job.ticket)), pr: mark.pr ?? null, merged: mark.pr !== undefined && stateOf(mark.pr) === 'merged' } : null }
  })
}

export const bugTicketsOf = (world: World, project: HubProject): (BugTicket & { firstSeenAt: string | null })[] => {
  const facts = world.automation[project.ticket]
  const fromHub = project.tickets
    .filter((ticket) => ticket.bug === true && ticket.id !== project.ticket)
    .map((ticket): BugTicket => ({ id: ticket.id, title: ticket.title, state: ticket.state, stateType: ticket.stateType, url: ticket.url, assignee: ticket.assignee ?? null, creator: ticket.creator ?? null, createdAt: ticket.createdAt ?? null, parent: ticket.parent ?? null, prs: ticket.prs, labels: ticket.labels }))
  const ids = new Set(fromHub.map((bug) => bug.id))
  // The hub is the newer reading of Linear; the poll only adds what the hub does not list.
  return [...fromHub, ...(facts?.bugs ?? []).filter((bug) => !ids.has(bug.id))].map((bug) => ({ ...bug, firstSeenAt: facts?.known[bug.id]?.firstSeenAt ?? null }))
}

export const idSources = (world: World): IdSources => ({
  projects: world.projects.map((project) => project.ticket),
  work: world.work.map((item) => ({ ...item, fixTicket: item.kind === 'alert' ? fixTicketOf(item) : null })),
  bugs: world.projects.flatMap((project) => bugTicketsOf(world, project).map((bug) => ({ ticket: bug.id, project: project.ticket, firstSeenAt: bug.firstSeenAt }))),
  alerts: world.alerts,
  devtestBugs: world.projects.flatMap((project) => {
    const job = lastDevtest(world, project.ticket)
    return job ? findingsOf(world, job).filter((finding) => !finding.dismissed).map((finding) => ({ job: job.id, index: finding.index, ticket: finding.ticket })) : []
  }),
  improvements: Object.entries(world.improvements).flatMap(([project, items]) => items.map((item) => ({ project, id: item.id }))),
})

export const worldIds = (world: World): ItemIds => itemIds(idSources(world))

export const ticketIn = (world: World, id: string): { ticket: HubTicket; project: HubProject } | null => {
  for (const project of world.projects) {
    const ticket = project.tickets.find((candidate) => candidate.id.toUpperCase() === id.toUpperCase())
    if (ticket) return { ticket, project }
  }
  return null
}

const keyOf = (pr: { repo: string; number: number }) => `${pr.repo}#${pr.number}`.toLowerCase()

export const prFactsOf = (world: World, project: string | null, pr: { repo: string; number: number }): PrFacts => {
  const key = keyOf(pr)
  const rollout = world.rollouts.findLast((candidate) => keyOf(candidate) === key) ?? null
  const check = world.jobs.findLast((job) => job.kind === 'verify' && job.input.pr === String(pr.number) && (project === null || job.ticket === project)) ?? null
  const devtest = project === null ? null : (world.jobs.findLast((job) => job.ticket === project && isFeatureDevtest(job) && job.state === 'done') ?? null)
  return {
    queue: world.queue.findLast((entry) => entry.key.toLowerCase() === key) ?? null,
    rollout,
    check: check && { state: check.state, passed: typeof check.result?.fixed === 'boolean' ? check.result.fixed : null },
    checkedAt: devtest?.startedAt ?? null,
    preview: world.previewTests?.[prId(pr.repo, pr.number)] ?? null,
  }
}

export const cardOfBug = (world: World, bug: BugTicket, project: string): BugCard<BugTicket, Job> => {
  const owner = world.projects.find((candidate) => candidate.ticket === project)
  const outside = Object.entries(world.prStates ?? {}).map(([key, state]) => [key.slice(key.indexOf('#') + 1), state] as const)
  const states: PrStates = Object.fromEntries([...outside, ...[...(owner?.prs ?? []), ...(owner?.teamPrs ?? [])].map((pr) => [pr.number, pr.state] as const)])
  const theirs = new Set((owner?.teamPrs ?? []).map((pr) => pr.number))
  const team = (owner?.teamPrs ?? []).filter((pr) => pr.tickets.includes(bug.id)).map((pr) => pr.number)
  const onDemo = world.rollouts.some((rollout) => rollout.state === 'on-demo' && rollout.bugTickets.includes(bug.id))
  return bugCard({ ...bug, prs: [...new Set([...bug.prs, ...team])] }, world.jobs.filter((job) => job.ticket === project), states, world.automation[project]?.holds[bug.id] ?? null, theirs, onDemo)
}
