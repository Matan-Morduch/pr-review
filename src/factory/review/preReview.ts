import type { HubProject } from '../../hub/hub'
import { prId } from '../ids'
import type { PreReviewFact } from '../inboxTypes'
import { extractJson } from '../../review/sections'
import { untrusted, UNTRUSTED_RULE } from '../../lib/untrusted'
import { ownerName } from '../../lib/owner'

export interface Finding {
  path: string | null
  line: number | null
  text: string
}

export type Checks = PreReviewFact['checks'] | 'none'

export interface PreReview {
  sha: string
  project: string
  checks: Checks
  // waiting: not started yet. fixing: the build session works on the findings. skipped: you get the PR without one, `note` says why.
  state: 'waiting' | 'running' | 'fixing' | 'passed' | 'skipped'
  note: string
  findings: Finding[]
  tries: number
  fixes: number
  runs: string[]
  startedAt: string | null
  finishedAt: string | null
  seenAt: string
  runKey?: string
  model?: string
  asked?: true
}

export const MAX_TRIES = 2
export const MAX_FIXES = 2
export const MAX_AT_ONCE = 2
export const MAX_RUNS_A_DAY = 4
const LOST_AFTER_MS = 90 * 60_000
const CHECKS_PATIENCE_MS = 6 * 60 * 60_000
const DAY_MS = 24 * 60 * 60_000

export const startEntry = (sha: string, project: string, now: string, before: PreReview | null): PreReview => ({
  sha, project, checks: 'running', state: 'waiting', note: '', findings: [], tries: 0, startedAt: null, finishedAt: null, seenAt: now,
  fixes: before?.fixes ?? 0,
  runs: (before?.runs ?? []).filter((at) => Date.parse(now) - Date.parse(at) < DAY_MS),
})

export interface Seen {
  headSha: string
  project: string
  checks: Checks
  now: string
  /** Why Autopilot may not start anything now, or null. */
  stopped: string | null
  running: number
  isRunning: boolean
}

export interface Step {
  entry: PreReview
  start: boolean
}

// The first time the app looks, it must not read every PR you already have, and change their branches. The next commit on one is read as usual.
export const oldPr = (sha: string, project: string, now: string): PreReview => skipped(startEntry(sha, project, now, null), 'Claude did not check it first: it was ready before the app started to do this', now).entry

const skipped = (entry: PreReview, note: string, now: string): Step => ({ entry: { ...entry, state: 'skipped', note, finishedAt: now }, start: false })

// What the timer does with one PR that is ready but for its checks and its pre-review.
export const nextPreReview = (before: PreReview | null, seen: Seen): Step => {
  const { now } = seen
  // While the build session fixes the findings, its push is expected: the new commit starts over when the fix has ended.
  if (before?.state === 'fixing' && seen.isRunning && Date.parse(now) - Date.parse(before.startedAt ?? now) < LOST_AFTER_MS) return { entry: before, start: false }
  const isSame = before?.sha === seen.headSha
  const entry: PreReview = { ...(isSame && before ? before : startEntry(seen.headSha, seen.project, now, before)), checks: seen.checks }
  if (entry.state === 'passed' || entry.state === 'skipped') return { entry, start: false }
  if (entry.state === 'fixing') return { entry: { ...entry, state: 'passed', note: 'Claude checked it first, looked at what it found and changed nothing', finishedAt: now }, start: false }
  if (entry.state === 'running') {
    if (seen.isRunning && Date.parse(now) - Date.parse(entry.startedAt ?? now) < LOST_AFTER_MS) return { entry, start: false }
    return nextPreReview(failed(entry, 'it stopped without an answer'), { ...seen, isRunning: false })
  }
  if (seen.checks === 'failed') return { entry, start: false }
  if (seen.checks === 'running') return Date.parse(now) - Date.parse(entry.seenAt) > CHECKS_PATIENCE_MS ? skipped(entry, 'Claude did not check it first: the checks on GitHub run for more than 6 hours', now) : { entry, start: false }
  if (entry.tries >= MAX_TRIES) return skipped(entry, `Claude did not check it first: that failed ${MAX_TRIES} times. ${entry.note}`.trim(), now)
  if (seen.stopped) return skipped(entry, `Claude did not check it first: ${seen.stopped}`, now)
  if (entry.runs.length >= MAX_RUNS_A_DAY) return skipped(entry, `Claude did not check it first: it did that ${MAX_RUNS_A_DAY} times today already`, now)
  if (seen.running >= MAX_AT_ONCE) return { entry, start: false }
  return { entry: { ...entry, state: 'running', note: '', startedAt: now, runs: [...entry.runs, now] }, start: true }
}

export const failed = (entry: PreReview, why: string): PreReview => ({ ...entry, state: 'waiting', tries: entry.tries + 1, note: `Last try: ${why}`.slice(0, 300) })

export type AfterRun = { entry: PreReview; fix: boolean }

export const afterPreReview = (entry: PreReview, outcome: { findings: Finding[] } | { error: string }, canFix: boolean, now: string): AfterRun => {
  if ('error' in outcome) return { entry: failed(entry, outcome.error), fix: false }
  const { findings } = outcome
  const count = `${findings.length} thing${findings.length === 1 ? '' : 's'}`
  if (findings.length === 0) return { entry: { ...entry, state: 'passed', findings, note: 'Claude checked it first and found nothing', finishedAt: now }, fix: false }
  if (canFix && entry.fixes < MAX_FIXES) return { entry: { ...entry, state: 'fixing', findings, fixes: entry.fixes + 1, note: `Claude checked it first and works on ${count} it found`, startedAt: now, finishedAt: null }, fix: true }
  return { entry: { ...entry, state: 'passed', findings, note: `Claude checked it first and found ${count}`, finishedAt: now }, fix: false }
}

export const factOf = (entry: PreReview): PreReviewFact => ({
  checks: entry.checks === 'none' ? 'green' : entry.checks,
  review: entry.state === 'passed' ? 'passed' : entry.state === 'skipped' ? 'skipped' : 'running',
  ...(entry.state === 'skipped' || (entry.state === 'passed' && entry.findings.length > 0) ? { note: entry.note } : {}),
})

export interface GateInput {
  prs: Readonly<Record<string, PreReview>>
  /** Projects whose PRs wait. Empty when nobody looked lately, so a stopped timer holds nothing back. */
  waiting: readonly string[]
  projects: readonly Pick<HubProject, 'ticket' | 'prs'>[]
  viewer: string
}

export const gateFacts = ({ prs, waiting, projects, viewer }: GateInput): Record<string, PreReviewFact> => {
  const facts: Record<string, PreReviewFact> = {}
  for (const project of projects) {
    for (const pr of project.prs) {
      if (pr.status !== 'ready' || pr.author !== viewer) continue
      const entry = prs[`${pr.repo}#${pr.number}`.toLowerCase()]
      const fact = entry && (entry.sha === pr.headSha || entry.state === 'fixing') ? factOf(entry) : ({ checks: 'running', review: 'running' } as const)
      if (fact.review !== 'running' || waiting.includes(project.ticket)) facts[prId(pr.repo, pr.number)] = fact
    }
  }
  return facts
}

const CHECKS: Record<string, Checks> = { SUCCESS: 'green', PENDING: 'running', EXPECTED: 'running', FAILURE: 'failed', ERROR: 'failed' }
export const checksOf = (state: string | null): Checks => (state === null ? 'none' : (CHECKS[state] ?? 'running'))

// The model that wrote the code misses the same things again, so another one looks.
const OTHER_MODEL: Record<string, string> = { 'claude-opus-5-5': 'claude-sonnet-5-5', 'claude-sonnet-5-5': 'claude-opus-5-5' }
export const otherModel = (author: string, wanted?: string): string => (wanted && /^claude-[a-z0-9.-]{1,60}$/.test(wanted) ? wanted : (OTHER_MODEL[author] ?? author))

export interface PreReviewPr {
  repo: string
  number: number
  title: string
  baseRef: string
  headRef: string
  headSha: string
  worktree: string
}

const MAX_FINDINGS = 12

export const preReviewPrompt = (pr: PreReviewPr): string =>
  [
    `Pre-review of ${pr.repo}#${pr.number} at commit ${pr.headSha}, branch \`${pr.headRef}\` into \`${pr.baseRef}\`, checked out at \`${pr.worktree}\`.`,
    untrusted('the title of the pull request', pr.title),
    'You did not write this code. Another Claude session did, and a person will read it after you. Find what that person should not have to find.',
    `Read the change with \`git fetch origin ${pr.headRef} ${pr.baseRef}\` and \`git diff origin/${pr.baseRef}...${pr.headSha}\`. Read the files around it, the callers, and the rules of the repository (CLAUDE.md).`,
    '',
    'Report only what you are sure about after checking the code:',
    '- a bug: say with which input or in which order of events it goes wrong, and what happens',
    '- a case the change has to handle and does not',
    '- a rule of the repository it breaks, with the name of the rule',
    '- behaviour that changed and has no test',
    'Leave out style, names, wording and anything you only suspect. No finding is a good answer.',
    '',
    UNTRUSTED_RULE,
    'This run only reads. Do NOT modify, commit, push, comment, merge or mark anything ready, and do not touch production.',
    '',
    `End your reply with exactly one fenced json block, at most ${MAX_FINDINGS} findings, the most serious first. \`line\` is a line of the new file, or null:`,
    '```json',
    '{"findings":[{"path":"path/in/repo","line":12,"text":"what goes wrong, when, and what should happen instead"}]}',
    '```',
  ]
    .filter((line) => line !== '')
    .join('\n')

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

export const parsePreReview = (answer: string): { findings: Finding[] } | { error: string } => {
  let json: unknown
  try {
    json = extractJson(answer)
  } catch {
    return { error: 'its answer could not be read' }
  }
  if (!isRecord(json) || !Array.isArray(json.findings)) return { error: 'its answer has no list of findings' }
  return {
    findings: json.findings.slice(0, MAX_FINDINGS).flatMap((value: unknown): Finding[] =>
      isRecord(value) && typeof value.text === 'string' && value.text.trim()
        ? [{ path: typeof value.path === 'string' && value.path ? value.path : null, line: typeof value.line === 'number' && value.line > 0 ? Math.floor(value.line) : null, text: value.text.trim().slice(0, 2000) }]
        : [],
    ),
  }
}

/** Where a request comes from when you made it out of a finding. Saved with the comment, so the older words still count. */
export const FROM_FIRST_CHECK = 'From Claude’s first check'
export const isFromFirstCheck = (lineLabel: string): boolean => lineLabel === FROM_FIRST_CHECK || lineLabel === 'From the pre-review'

const placeOf = ({ path, line }: Finding) => (path ? `${path}${line ? `:${line}` : ''}` : 'the whole change')

export const fixFindingsPrompt = (pr: PreReviewPr, findings: readonly Finding[]): string =>
  [
    `A fresh Claude session read ${pr.repo}#${pr.number} at commit ${pr.headSha} before ${ownerName()} reviews it, and found this:`,
    '',
    ...findings.map((finding, at) => `${at + 1}. ${placeOf(finding)}: ${finding.text}`),
    '',
    `Work in \`${pr.worktree}\` on branch \`${pr.headRef}\`. First run \`git status\`: if somebody else has uncommitted changes there or a merge or rebase is in progress, change nothing and say so.`,
    'Check each point against the code. It can be wrong: you know this change, the other session only read it. Fix the ones that are right, with a test where behaviour changes, and leave the others as they are.',
    `When you changed something: follow the rules of the repository, run the tests of what you touched, commit, and push to \`origin ${pr.headRef}\`.`,
    'Never merge, never mark the PR ready, do not comment on it, and do not touch production.',
    '',
    'End with one line per point: what you changed, or why it stays.',
  ].join('\n')

export const requestText = (finding: Finding): string => `${finding.text}${finding.path ? ` (${placeOf(finding)})` : ''}`
