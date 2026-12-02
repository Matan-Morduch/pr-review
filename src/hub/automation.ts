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
}

export interface KnownBug {
  firstSeenAt: string
  seenAt: string | null
}

export interface ProjectSettings {
  fullstack: string | null
  slackChannel: string | null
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
  bugs: (BugTicket & { firstSeenAt: string | null; isNew: boolean })[]
  rollouts: Rollout[]
  log: LogEntry[]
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

export const DEFAULT_SETTINGS: ProjectSettings = { fullstack: null, slackChannel: null, auto: false }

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

export const rolloutPrompt = (sha: string): string =>
  [
    `Use the notify-deployed skill in status-query mode: has commit ${sha} reached the demo environment?`,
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
