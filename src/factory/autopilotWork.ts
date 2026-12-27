import { type BugTicket, type Rollout, WITH_QA_STATE } from '../hub/automation'
import { bugSubject, parseDevtest, ticketRequest } from '../hub/devtest'
import { holdRechecks, withCurrentHold } from '../hub/holds'
import { followUps, type Job, type JobRequest, laneOf, refixRequest, rolloutRetries } from '../hub/jobs'
import type { FeatureDone } from './itemFeature'
import { isFeatureDevtest } from './itemWorld'
import { handoverMessage } from './sendText'
import { type ActionId, decide, type DecideContext, MAX_TRIES, type SkipReason } from './autopilot'

export type Doing =
  | { type: 'job'; request: JobRequest }
  | { type: 'move'; ticket: string; to: string; job: string }
  | { type: 'comment'; ticket: string; body: string; job: string }
  | { type: 'alert'; link: string; title: string }
  | { type: 'slices'; work: string; slices: string[] }
  | { type: 'restack'; ticket: string }
  | { type: 'prepare'; repo: string; number: number; sha: string }
  | { type: 'preview-test'; repo: string; number: number; sha: string }

// One thing Autopilot could do now. It is read from the state every time, so it disappears by itself when its reason does.
export interface Candidate {
  key: string
  action: ActionId
  project: string
  subject: string
  title: string
  why: string
  doing: Doing
  causeAt?: string
  held?: boolean
  failedChecks?: number
  clicked?: boolean
  // Offered next to the candidate it replaces, and never started without a click.
  alwaysAsk?: boolean
  // Part of a bigger step: it goes out with that step or not at all.
  quiet?: boolean
  countsAsRun?: boolean
}

export interface ProjectFacts {
  project: string
  bugs: (Pick<BugTicket, 'id' | 'title' | 'state' | 'stateType' | 'prs'> & { url?: string })[]
  rollouts: Pick<Rollout, 'number' | 'state' | 'bugTickets' | 'mergeSha' | 'nextCheckAt'>[]
  holds: Record<string, string>
  holdsEnded: Record<string, string>
  fullstack: string | null
  jobs: Job[]
  // False when the app may not watch rollouts by itself: then a merged fix is offered for a check instead.
  watching: boolean
  now: number
  // Every PR of the stack merged and nothing left of the plan: see `wholeFeatureDone`.
  featureDone?: FeatureDone | null
  featureCheckElsewhere?: boolean
}

export const STANDALONE = 'standalone'
// The one choice for all projects.
export const ALL = 'all'
const FIRST_LOOK = /failed qa|triage|to ?do|backlog/i
// Longer than a weekend: a comment waits for your work hours.
const COMMENT_FOR_MS = 4 * 24 * 60 * 60 * 1000

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const listOf = (value: string | undefined): string[] => (value ?? '').split(/[\s,]+/).filter(Boolean)
const isOpen = (bug: { stateType: string }) => bug.stateType !== 'completed' && bug.stateType !== 'canceled'
const ended = (job: Job): string => job.finishedAt ?? job.createdAt
export const bugsOfCheck = (job: Pick<Job, 'input'>): string[] => listOf(job.input.bugs)

const ACTION_OF: Partial<Record<JobRequest['kind'], ActionId>> = { investigate: 'investigate', fix: 'fix', revert: 'fix', handover: 'handover', ticket: 'ticket', verify: 'check-demo', 'spec-sync': 'scan', improvements: 'scan', monitor: 'scan' }
export const actionOfJob = (kind: JobRequest['kind']): ActionId | null => ACTION_OF[kind] ?? null

const isActive = (job: Pick<Job, 'state'>) => job.state === 'queued' || job.state === 'running'

// One check of a whole feature at a time, so a deploy that finds several finished features does not start them all at once.
export const featureCheckBusy = (jobs: readonly Job[], project: string): boolean => jobs.some((job) => job.ticket !== project && job.action === 'feature-check' && isActive(job))

// The same pull request checked twice is one failed try, and a check that passed starts the count again.
export const failedChecksOf = (bug: string, jobs: readonly Job[]): number => {
  const failed = new Set<string>()
  for (const job of jobs) {
    if (job.kind !== 'verify' || job.state !== 'done' || !bugsOfCheck(job).includes(bug)) continue
    if (job.result?.fixed === true) failed.clear()
    if (job.result?.fixed === false) failed.add(job.input.pr ?? job.subject)
  }
  return failed.size
}

export interface PlannedMove {
  ticket: string
  to: string
}
const plannedMoves = (job: Job): PlannedMove[] =>
  Array.isArray(job.result?.canMove) ? (job.result.canMove as Partial<PlannedMove>[]).filter((move): move is PlannedMove => typeof move?.ticket === 'string' && typeof move?.to === 'string') : []
const movedTickets = (job: Job): string[] => (Array.isArray(job.result?.moved) ? job.result.moved : []).flatMap((entry: unknown) => (typeof entry === 'string' ? [entry.split('->')[0].trim()] : []))

const commentedOn = (job: Job): unknown[] => (Array.isArray(job.result?.commentedOn) ? job.result.commentedOn : [])

export const checkComment = (job: Pick<Job, 'result' | 'input'>): string => {
  const said = text(job.result?.detail).trim()
  const head = job.result?.fixed !== true ? 'Checked on demo: the bug is still there.' : job.input.hold ? `Checked on demo: this part works. Still open: ${job.input.hold}.` : 'Checked on demo: the bug is gone.'
  return said ? `${head}\n\n${said}` : head
}

export const candidatesOf = (facts: ProjectFacts): Candidate[] => {
  const { project, bugs, rollouts, holds, holdsEnded, fullstack, jobs, watching, now, featureDone = null, featureCheckElsewhere = false } = facts
  const known = new Map(bugs.map((bug) => [bug.id, bug]))
  const open = new Set(bugs.filter(isOpen).map((bug) => bug.id))
  const held = (ids: string[]) => ids.some((id) => holds[id] !== undefined)
  const has = (kinds: Job['kind'][], subject: string) => jobs.some((job) => kinds.includes(job.kind) && job.subject === subject)
  const after = (kinds: Job['kind'][], subject: string, cause: Job) => jobs.some((job) => kinds.includes(job.kind) && job.subject === subject && job !== cause && job.createdAt >= ended(cause))
  const isLatest = (cause: Job) => jobs.findLast((job) => job.kind === cause.kind && job.subject === cause.subject && job.state === 'done') === cause
  const untouched = (id: string) => {
    const bug = known.get(id)
    return !bug || (isOpen(bug) && bug.prs.length === 0 && !WITH_QA_STATE(bug.state))
  }
  const found: Candidate[] = []
  const add = (key: string, action: ActionId, subject: string, title: string, why: string, doing: Doing, over: Partial<Candidate> = {}) => void found.push({ key, action, project, subject, title, why, doing, ...over })
  const start = (request: JobRequest): Doing => ({ type: 'job', request })

  const newBugs = () => {
    for (const bug of bugs) {
      if (!isOpen(bug) || bug.prs.length > 0 || !FIRST_LOOK.test(bug.state) || has(['investigate', 'fix', 'handover'], bug.id)) continue
      add(`investigate:${bug.id}`, 'investigate', bug.id, `Look into ${bug.id}`, bug.title, start({ kind: 'investigate', subject: bug.id, input: { bug: bug.id } }))
    }
  }

  const checks = () => {
    for (const rollout of rollouts) {
      const subject = `#${rollout.number}`
      const ready = rollout.state === 'on-demo' || (!watching && rollout.state !== 'gave-up' && Date.parse(rollout.nextCheckAt) <= now)
      if (!ready || rollout.bugTickets.length === 0 || has(['verify'], subject)) continue
      const request = withCurrentHold({ kind: 'verify', subject, input: { bugs: rollout.bugTickets.join(', '), pr: String(rollout.number), sha: rollout.mergeSha } }, holds)
      add(`check:${subject}`, 'check-demo', subject, `Check ${subject} on demo`, `the fix of ${rollout.bugTickets.join(', ')} is ${rollout.state === 'on-demo' ? 'on demo' : 'merged'}`, start(request))
    }
    for (const request of holdRechecks(jobs, holds, holdsEnded, open)) {
      const endedAt = listOf(request.input.bugs).map((bug) => holdsEnded[bug] ?? '').join()
      add(`recheck:${request.subject}:${endedAt}`, 'check-demo', request.subject, `Check ${request.subject} on demo again`, 'the other part of the bug is done', start(request))
    }
    for (const request of rolloutRetries(jobs, now)) add(`retry:${request.subject}:${request.input.rolloutTry}`, 'rollout-retry', request.subject, `Check ${request.subject} on demo again`, 'the change was not on demo yet', start(withCurrentHold(request, holds)), { countsAsRun: false })
  }

  const afterFinding = (cause: Job) => {
    if (cause.kind === 'investigate' && !isLatest(cause)) return
    for (const request of followUps(cause, { auto: true, fullstack, slackChannel: null, readChannels: [] })) {
      const bug = request.subject
      if (!untouched(bug) || (cause.kind === 'ticket' ? has(['fix', 'handover'], bug) : after(['fix', 'handover'], bug, cause))) continue
      const isHandover = request.kind === 'handover'
      const chained = cause.kind === 'ticket' && cause.input.then === 'fix'
      const why = text(request.input.context ?? request.input.summary) || `a ${isHandover ? 'frontend' : 'backend'} bug, and Claude is sure`
      add(`${request.kind}:${bug}:${cause.id}`, chained ? 'ticket-fix' : isHandover ? 'handover' : 'fix', bug, isHandover ? `Hand ${bug} over to ${fullstack}` : `Open a draft PR that fixes ${bug}`, why, start(isHandover && fullstack ? { ...request, input: { ...request.input, to: fullstack, message: handoverMessage(bug, text(request.input.summary), fullstack, known.get(bug)?.url ?? '') } } : request), { causeAt: ended(cause), held: held([bug]) })
    }
  }

  const afterDevtest = (cause: Job) => {
    if (!isLatest(cause)) return
    for (const bug of parseDevtest(cause.result)?.bugs ?? []) {
      const subject = bugSubject(bug.title)
      if (!bug.sure || (cause.dismissed ?? []).includes(bug.title) || has(['ticket'], subject)) continue
      add(`ticket:${cause.id}:${subject}`, 'ticket', bug.title, `Create a ticket: ${bug.title}`, `found by the test on demo · ${bug.area}`, start(ticketRequest(bug)), { causeAt: ended(cause) })
    }
  }

  const afterCheck = (cause: Job) => {
    if (!isLatest(cause)) return
    const causeAt = ended(cause)
    const ids = bugsOfCheck(cause)
    const lane = laneOf(cause)
    const clicked = cause.input.asked === 'you'
    const pr = cause.input.pr ?? ''
    const { fixed, detail } = cause.result ?? {}
    const closed = ids.some((id) => known.has(id) && !open.has(id))
    if (fixed === false && !cause.input.hold && !closed && !after(['fix', 'revert'], lane, cause) && !after(['verify'], cause.subject, cause)) {
      const failedChecks = Math.max(1, ...ids.map((id) => failedChecksOf(id, jobs)))
      const why = `the check of #${pr} on demo failed: ${text(detail)}`
      add(`fix:${lane}:${cause.id}`, 'fix', lane, `Fix again, try ${failedChecks + 1} of ${MAX_TRIES}`, why, start(refixRequest(cause)), { causeAt, held: held(ids), failedChecks })
      if (pr) add(`revert:${pr}:${cause.id}`, 'fix', lane, `Revert #${pr}`, why, start({ kind: 'revert', subject: lane, input: { bug: ids.join(', '), pr, sha: cause.input.sha ?? '', why: text(detail) } }), { causeAt, alwaysAsk: true })
    }
    const moves = plannedMoves(cause)
    const moved = movedTickets(cause)
    for (const { ticket, to } of fixed === true ? moves : []) {
      if (moved.includes(ticket) || known.get(ticket)?.state === to || (known.has(ticket) && !open.has(ticket))) continue
      add(`move:${ticket}:${cause.id}`, 'move', ticket, `Move ${ticket} to ${to}`, `checked on demo: ${text(detail)}`, { type: 'move', ticket, to, job: cause.id }, { causeAt, held: held([ticket]), clicked, countsAsRun: false })
    }
    const isNews = cause.result?.canMove !== undefined && now - Date.parse(causeAt) < COMMENT_FOR_MS
    const isSettled = fixed === false || (fixed === true && moves.every((move) => moved.includes(move.ticket)))
    if (isNews && isSettled)
      for (const ticket of ids.filter((id) => !commentedOn(cause).includes(id))) add(`comment:${ticket}:${cause.id}`, 'move', ticket, `Comment on ${ticket}: ${fixed ? 'checked on demo' : 'still broken on demo'}`, text(detail), { type: 'comment', ticket, body: checkComment(cause), job: cause.id }, { causeAt, clicked, quiet: true, countsAsRun: false })
  }

  const wholeFeature = () => {
    if (!featureDone || featureCheckElsewhere) return
    // Any check of the feature since the last merge answers it, also one that failed or that you stopped: trying again is your click.
    if (jobs.some((job) => isFeatureDevtest(job) && (isActive(job) || Date.parse(job.createdAt) >= Date.parse(featureDone.at)))) return
    add(`feature-check:${project}:${featureDone.at}`, 'feature-check', project, 'Test the whole feature on demo', `all ${featureDone.prs} PRs merged`, start({ kind: 'devtest', subject: project, input: {} }))
  }

  newBugs()
  checks()
  wholeFeature()
  for (const cause of jobs) {
    if (cause.state !== 'done' || !cause.result || cause.stopped) continue
    if (cause.kind === 'investigate' || cause.kind === 'ticket') afterFinding(cause)
    if (cause.kind === 'devtest') afterDevtest(cause)
    if (cause.kind === 'verify') afterCheck(cause)
  }
  return found
}

export interface Plan {
  run: Candidate[]
  propose: Candidate[]
  skip: { candidate: Candidate; why: SkipReason }[]
}

export type PlanContext = Omit<DecideContext, 'held' | 'failedChecks' | 'clicked'> & {
  // Follow-ups of work that finished before this are old: the app never started them then, so it must not start them all at once now.
  since?: string | null
}

export const planOf = (candidates: readonly Candidate[], context: PlanContext): Plan => {
  const plan: Plan = { run: [], propose: [], skip: [] }
  for (const candidate of candidates) {
    if (context.since && candidate.causeAt !== undefined && candidate.causeAt < context.since) continue
    const { held, failedChecks, clicked } = candidate
    if (candidate.alwaysAsk) {
      if (context.policy.on && context.policy.levels[candidate.action] !== 'never') plan.propose.push(candidate)
      continue
    }
    const decision = decide(candidate.action, { ...context, held, failedChecks, clicked })
    if (decision.do === 'skip') plan.skip.push({ candidate, why: decision.why })
    else if (decision.do === 'run') plan.run.push(candidate)
    else if (!candidate.quiet) plan.propose.push(candidate)
  }
  return plan
}

const NOUN: Partial<Record<ActionId, [string, string]>> = {
  investigate: ['investigation', 'investigations'],
  'check-demo': ['check on demo', 'checks on demo'],
  'feature-check': ['test of the whole feature', 'tests of the whole feature'],
  fix: ['fix', 'fixes'],
  ticket: ['ticket', 'tickets'],
  handover: ['hand-over', 'hand-overs'],
  move: ['ticket move', 'ticket moves'],
  'ticket-fix': ['fix', 'fixes'],
  'rollout-retry': ['check on demo', 'checks on demo'],
  'next-slices': ['start of the next parts', 'starts of the next parts'],
  restack: ['restack', 'restacks'],
  prepare: ['review to prepare', 'reviews to prepare'],
  'preview-test': ['test on a preview', 'tests on a preview'],
}

const counted = (candidates: readonly Candidate[]): string => {
  const counts = new Map<[string, string], number>()
  for (const { action, quiet } of candidates) {
    const noun = [...counts.keys()].find(([one]) => one === NOUN[action]?.[0]) ?? NOUN[action]
    if (noun && !quiet) counts.set(noun, (counts.get(noun) ?? 0) + 1)
  }
  const parts = [...counts].map(([[one, many], count]) => `${count} ${count === 1 ? one : many}`)
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? '')
}

export const previewText = (plan: Plan): string => {
  const starts = counted(plan.run)
  const asks = counted(plan.propose.filter((candidate) => !candidate.alwaysAsk))
  if (!starts && !asks) return 'starts nothing now'
  return `${[starts && `starts ${starts}`, asks && `proposes ${asks}`].filter(Boolean).join(' and ')} now`
}
