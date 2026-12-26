import { channelsInText, cleanChannels } from '../lib/channelNames'
import type { MoveTarget } from './jobs'

export interface BugTicket {
  id: string
  title: string
  state: string
  stateType: string
  url: string
  assignee: string | null
  creator: string | null
  createdAt: string | null
  parent: string | null
  prs: number[]
  labels?: string[]
  creatorId?: string | null
}

export const isEscalation = (labels: string[] | undefined): boolean => (labels ?? []).some((label) => /escalation/i.test(label))

export interface KnownBug {
  firstSeenAt: string
  seenAt: string | null
}

export interface ProjectSettings {
  fullstack: string | null
  // The one channel Claude posts in: questions for product.
  slackChannel: string | null
  // The channels Claude only reads: improvement requests and what the spec is compared with.
  readChannels: string[]
  auto: boolean
}

export type RolloutState = 'waiting' | 'on-demo' | 'blocked' | 'gave-up'

export interface Rollout {
  id: string
  ticket: string
  repo: string
  number: number
  title: string
  bugTickets: string[]
  mergeSha: string
  mergedAt: string
  state: RolloutState
  note: string
  checks: number
  blockedChecks: number
  lastCheckAt: string | null
  nextCheckAt: string
  dismissed: boolean
  hidden?: boolean
}

export interface LogEntry {
  at: string
  ticket: string
  text: string
  url?: string
}

export interface AutomationView {
  ticket: string
  settings: ProjectSettings
  bugs: (BugTicket & { firstSeenAt: string | null; isNew: boolean; moveTo: MoveTarget })[]
  rollouts: Rollout[]
  log: LogEntry[]
  holds: Record<string, string>
  lastPollAt: string | null
  pollError: string | null
  linear: boolean
}

export interface ServerNotice {
  id: string
  level: 'warning' | 'info'
  title: string
  text: string
  link: string
}

export const DEFAULT_SETTINGS: ProjectSettings = { fullstack: null, slackChannel: null, readChannels: [], auto: true }

// Settings saved before there were two kinds have one channel, which was used for reading and for posting.
export const settingsFrom = (stored: Partial<ProjectSettings> | undefined): ProjectSettings => {
  const saved = channelsInText(stored?.slackChannel)
  return { ...DEFAULT_SETTINGS, ...stored, slackChannel: saved.length === 1 ? saved[0] : null, readChannels: stored?.readChannels ? cleanChannels(stored.readChannels) : saved }
}

const OPEN_STATE = (stateType: string) => stateType !== 'completed' && stateType !== 'canceled'

export const openBugs = <T extends { stateType: string }>(bugs: T[]): T[] => bugs.filter((bug) => OPEN_STATE(bug.stateType))

export const withBugsSeen = (known: Record<string, KnownBug>, bugs: { id: string }[], now: string, firstPoll: boolean): Record<string, KnownBug> => {
  const next = { ...known }
  for (const bug of bugs) if (!next[bug.id]) next[bug.id] = { firstSeenAt: now, seenAt: firstPoll ? now : null }
  return next
}

export const newBugs = <T extends { id: string; stateType: string }>(known: Record<string, KnownBug>, bugs: T[]): T[] =>
  openBugs(bugs).filter((bug) => known[bug.id] !== undefined && known[bug.id].seenAt === null)

const MINUTE = 60_000
export const POLL_EVERY_MS = 30 * MINUTE
const FIRST_CHECK_AFTER_MS = 8 * MINUTE
const QUICK_CHECK_MS = 10 * MINUTE
const QUICK_CHECKS = 12
const SLOW_CHECK_MS = 30 * MINUTE
const GIVE_UP_AFTER_MS = 24 * 60 * MINUTE
const BLOCKED_CHECKS_BEFORE_GIVING_UP = 4
export const TRACK_MERGES_FOR_MS = 48 * 60 * MINUTE

export const firstCheckAt = (mergedAt: string, now: number): string => new Date(Math.max(now, Date.parse(mergedAt) + FIRST_CHECK_AFTER_MS)).toISOString()

export interface RolloutAnswer {
  deployed: boolean | null
  detail: string
}

export const parseRolloutAnswer = (text: string): RolloutAnswer | null => {
  const candidates = text.match(/\{[^{}]*"deployed"[^{}]*\}/g) ?? []
  for (const candidate of candidates.reverse()) {
    try {
      const parsed = JSON.parse(candidate) as { deployed?: unknown; detail?: unknown }
      if (parsed.deployed === true || parsed.deployed === false || parsed.deployed === null) return { deployed: parsed.deployed, detail: typeof parsed.detail === 'string' ? parsed.detail.slice(0, 300) : '' }
    } catch {
      continue
    }
  }
  return null
}

export const afterRolloutCheck = (rollout: Rollout, answer: RolloutAnswer | null, failure: string | null, now: number): Rollout => {
  const at = new Date(now).toISOString()
  const checked = { ...rollout, checks: rollout.checks + 1, lastCheckAt: at }
  if (answer?.deployed === true) return { ...checked, state: 'on-demo', note: answer.detail || 'the commit is on demo', dismissed: false }
  const tooOld = now - Date.parse(rollout.mergedAt) > GIVE_UP_AFTER_MS
  if (answer?.deployed === false) {
    if (tooOld) return { ...checked, state: 'gave-up', note: `not on demo a day after the merge. ${answer.detail}`.trim(), dismissed: false }
    const wait = checked.checks <= QUICK_CHECKS ? QUICK_CHECK_MS : SLOW_CHECK_MS
    return { ...checked, state: 'waiting', blockedChecks: 0, note: answer.detail || 'not on demo yet', nextCheckAt: new Date(now + wait).toISOString() }
  }
  const reason = (answer?.detail || failure || 'Claude did not say whether the commit is on demo').slice(0, 300)
  const blockedChecks = rollout.blockedChecks + 1
  if (blockedChecks >= BLOCKED_CHECKS_BEFORE_GIVING_UP || tooOld) return { ...checked, blockedChecks, state: 'gave-up', note: `could not check: ${reason}`, dismissed: false }
  return { ...checked, blockedChecks, state: 'blocked', note: `could not check: ${reason}`, nextCheckAt: new Date(now + SLOW_CHECK_MS).toISOString(), dismissed: rollout.state === 'blocked' ? rollout.dismissed : false }
}

export interface MergedPr {
  repo: string
  number: number
  title: string
  url: string
  mergeSha: string
  mergedAt: string
}

export const rolloutIdOf = (pr: Pick<MergedPr, 'repo' | 'number'>): string => `${pr.repo}#${pr.number}`

export const isSamePr = (one: Pick<MergedPr, 'repo' | 'number'>, other: Pick<MergedPr, 'repo' | 'number'>): boolean => rolloutIdOf(one).toLowerCase() === rolloutIdOf(other).toLowerCase()

export const isWatched = (rollouts: readonly Pick<Rollout, 'repo' | 'number'>[], pr: Pick<MergedPr, 'repo' | 'number'>): boolean => rollouts.some((rollout) => isSamePr(rollout, pr))

export const newRollout = (ticket: string, pr: MergedPr, bugTickets: string[], now: number): Rollout => ({
  id: rolloutIdOf(pr),
  ticket,
  repo: pr.repo,
  number: pr.number,
  title: pr.title,
  bugTickets,
  mergeSha: pr.mergeSha,
  mergedAt: pr.mergedAt,
  state: 'waiting',
  note: 'merged, waiting for the rollout to demo',
  checks: 0,
  blockedChecks: 0,
  lastCheckAt: null,
  nextCheckAt: firstCheckAt(pr.mergedAt, now),
  dismissed: false,
})

export interface WatchableProject {
  ticket: string
  tickets: { id: string; bug?: boolean }[]
  prs: { repo: string; number: number; url: string; bug?: boolean; tickets: string[] }[]
}

export const watchReasonOf = (project: WatchableProject, pr: Pick<MergedPr, 'repo' | 'number'>, improvementPrs: ReadonlySet<string>): { what: 'Bug fix' | 'Improvement'; bugTickets: string[] } | null => {
  const known = project.prs.find((candidate) => isSamePr(candidate, pr))
  if (!known || (known.bug !== true && !improvementPrs.has(known.url))) return null
  return { what: known.bug === true ? 'Bug fix' : 'Improvement', bugTickets: project.tickets.filter((ticket) => ticket.bug === true && known.tickets.includes(ticket.id)).map((ticket) => ticket.id) }
}

export const recheckedRollout = (rollout: Rollout, now: number): Rollout => ({ ...rollout, state: 'waiting', note: 'checking again, asked by you', blockedChecks: 0, nextCheckAt: new Date(now).toISOString(), dismissed: true })

export const rolloutPrompt = (sha: string): string =>
  [
    `Use the notify-deployed skill in status-query mode: has commit ${sha} reached the demo environment?`,
    'It has reached demo when every demo service that runs code changed by this commit is set to an image that contains the commit and has its new pods ready. Old pods that are still shutting down do not count against it, and neither do services that do not use the changed code, even when their own rollout is unfinished.',
    'Check once. Do not start a monitor, do not send a notification, do not run any follow-up action, and do not change anything.',
    'Finish with one line of JSON and nothing after it:',
    '{"deployed": true | false | null, "detail": "<one sentence>"}',
    'Use null when you could not check (kubectl missing, cluster not reachable, login expired) and say why in detail.',
  ].join('\n')

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

export const noticesOf = (projects: { ticket: string; fresh: { id: string; title: string }[] }[], rollouts: Rollout[]): ServerNotice[] => [
  ...projects
    .filter((project) => project.fresh.length > 0)
    .map((project) => ({
      id: `qa-bugs:${project.ticket}`,
      level: 'warning' as const,
      title: `${plural(project.fresh.length, 'new bug ticket')} under ${project.ticket}`,
      text: project.fresh
        .slice(0, 4)
        .map((bug) => `${bug.id} ${bug.title}`)
        .join('\n'),
      link: `?project=${encodeURIComponent(project.ticket)}`,
    })),
  ...rollouts
    .filter((rollout) => !rollout.dismissed && rollout.state !== 'waiting')
    .map((rollout) => ({
      id: `rollout:${rollout.id}`,
      level: rollout.state === 'on-demo' ? ('info' as const) : ('warning' as const),
      title: rollout.state === 'on-demo' ? `The fix in #${rollout.number} is on demo` : `Could not tell whether #${rollout.number} is on demo`,
      text: rollout.state === 'on-demo' ? `${rollout.bugTickets.join(', ')}: ready to be dev tested.` : rollout.note,
      link: `?pr=${encodeURIComponent(`${rollout.repo}#${rollout.number}`)}`,
    })),
]

export type BugStep = 'new' | 'investigated' | 'review' | 'demo' | 'devtest' | 'others'

export interface BoardJob {
  id: string
  kind: string
  subject: string
  state: 'queued' | 'running' | 'done' | 'failed'
  input: Record<string, string>
  result: Record<string, unknown> | null
  steps?: { label: string; state: string; note: string }[] | null
}

const STILL_ROLLING = /not (yet )?fully rolled out|still rolling out/i
export const MAX_ROLLOUT_TRIES = 12
export const ROLLOUT_RETRY_MS = 5 * 60_000

export const waitsForRollout = (job: Pick<BoardJob, 'kind' | 'state' | 'result'>): boolean =>
  job.kind === 'verify' && job.state === 'done' && job.result?.fixed !== true && job.result?.fixed !== false && (job.result?.rolledOut === false || STILL_ROLLING.test(typeof job.result?.detail === 'string' ? job.result.detail : ''))

export const rolloutTriesOf = (job: Pick<BoardJob, 'input'>): number => Number(job.input.rolloutTry ?? 0) || 0

export type PrStates = Record<number, 'open' | 'closed' | 'merged'>

export interface BugCard<B, J> {
  bug: B
  step: BugStep
  working: J | null
  last: J | null
  finding: J | null
  openPrs: number[]
  mergedPrs: number[]
  teamOpen: number[]
  teamMerged: number[]
  otherPartMerged: boolean
}

export const prNumberOf = (url: unknown): number | null => {
  const found = typeof url === 'string' ? /\/pull\/(\d+)/.exec(url) : null
  return found ? Number(found[1]) : null
}

export const WITH_QA_STATE = (state: string) => /qa/i.test(state) && !/fail/i.test(state)
const WITH_QA = WITH_QA_STATE

export const jobsOfBug = <J extends BoardJob>(bugId: string, jobs: J[]): J[] =>
  jobs.filter((job) => job.subject === bugId || (job.kind === 'verify' && (job.input.bugs ?? '').split(/[\s,]+/).includes(bugId)))

export const bugCard = <B extends { id: string; state: string; prs: number[] }, J extends BoardJob>(bug: B, jobs: J[], prStates: PrStates, hold: string | null = null, theirs: ReadonlySet<number> = new Set(), onDemo = false): BugCard<B, J> => {
  const mine = jobsOfBug(bug.id, jobs)
  const working = mine.findLast((job) => job.state === 'queued' || job.state === 'running') ?? null
  const last = mine.findLast((job) => job.kind !== 'chat' && (job.state === 'done' || job.state === 'failed')) ?? null
  const finding = mine.findLast((job) => job.kind === 'investigate' && job.state === 'done' && job.result !== null) ?? null
  const handedOver = mine.findLast((job) => job.kind === 'handover' && job.state === 'done')?.result?.done === true
  const fixed = mine.filter((job) => job.kind === 'fix' && job.state === 'done').map((job) => prNumberOf(job.result?.prUrl))
  const linked = [...new Set([...bug.prs, ...fixed.filter((number): number is number => number !== null)])]
  const prs = linked.filter((number) => !theirs.has(number))
  const teamOpen = linked.filter((number) => theirs.has(number) && prStates[number] === 'open')
  const teamMerged = linked.filter((number) => theirs.has(number) && prStates[number] === 'merged')
  const openPrs = prs.filter((number) => (prStates[number] ?? 'open') === 'open')
  const mergedPrs = prs.filter((number) => prStates[number] === 'merged')
  const partDone = hold !== null && openPrs.length === 0 && mergedPrs.length > 0 && mine.findLast((job) => job.kind === 'verify' && job.state === 'done')?.result?.fixed === true
  const withTeammate = teamOpen.length + teamMerged.length > 0
  const step: BugStep = WITH_QA(bug.state) || handedOver || partDone ? 'others' : openPrs.length > 0 ? 'review' : mergedPrs.length > 0 ? (onDemo || mine.some((job) => job.kind === 'verify') ? 'devtest' : 'demo') : withTeammate ? 'others' : finding ? 'investigated' : 'new'
  const otherPartMerged = partDone && !WITH_QA(bug.state) && teamOpen.length === 0 && teamMerged.length > 0
  return { bug, step, working, last, finding, openPrs, mergedPrs, teamOpen, teamMerged, otherPartMerged }
}

const SETTINGS_NOISE = /^Automatic actions turned o(n|ff)$/

export const worthShowing = (entry: LogEntry): boolean => !SETTINGS_NOISE.test(entry.text)

export const WORKING_TEXT: Record<string, string> = {
  investigate: 'Investigating',
  fix: 'Fixing',
  handover: 'Handing over',
  verify: 'Dev testing on demo',
  chat: 'Answering you',
}
