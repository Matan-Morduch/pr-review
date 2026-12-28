import type { Candidate } from '../factory/autopilotWork'
import type { PreReviewFact } from '../factory/inboxTypes'
import type { HubPr, HubProject } from './hub'
import { blockedByConflict, type ConflictFixShown, isWorking, type Line, linesOf, PREVIEW_REPO, type PreviewJob, type PreviewTest } from './previewTest'

// The preview test that starts by itself: after Claude's first check, before you review.

export const HOLD_MS = 2 * 60 * 60_000
export const DEMO_CATCHES_UP_MS = 30 * 60_000
export const MAX_AUTO_TESTS_A_DAY = 4
const DAY_MS = 24 * 60 * 60_000
const AGAIN_MS = 10 * 60_000

export interface SeenPr {
  sha: string
  // later: nobody knows yet, because the preview's comment comes only once it is built.
  offered: 'yes' | 'no' | 'later'
  // When its checks passed and Claude had checked it first: from then on only this test holds it back.
  settledAt: string | null
  // It was ready before the app started to do this.
  old?: true
}

export interface PreviewFact {
  state: 'running' | 'bugs' | 'passed' | 'untested'
  note: string
}

type Tested = { test: PreviewTest; jobs: readonly PreviewJob[] }

export const seenKey = (pr: Pick<HubPr, 'repo' | 'number'>): string => `${pr.repo}#${pr.number}`

export const isSettledGate = (gate: PreReviewFact | undefined): boolean => gate !== undefined && gate.checks !== 'failed' && (gate.review === 'skipped' || (gate.review === 'passed' && gate.checks === 'green'))

export const mayBeTested = (pr: HubPr, viewer: string): boolean => pr.state === 'open' && pr.author === viewer && pr.repo.toLowerCase() === PREVIEW_REPO

// `kind` is what GitHub says about the PR; null when it did not answer or was not asked.
export const nextSeen = (before: SeenPr | undefined, now: { sha: string; at: string; gate: PreReviewFact | undefined; kind: 'yes' | 'no' | 'no-preview' | null }): SeenPr => {
  const kept = before?.sha === now.sha ? before : undefined
  const isSettled = isSettledGate(now.gate)
  const known = kept?.offered === 'yes' || kept?.offered === 'no' ? kept.offered : null
  const offered = known ?? (now.kind === null ? 'later' : now.kind === 'no-preview' ? (isSettled ? 'no' : 'later') : now.kind)
  return { sha: now.sha, offered, settledAt: kept?.settledAt ?? (isSettled ? now.at : null), ...(kept?.old ? { old: true as const } : {}) }
}

export const isOnHead = (test: Pick<PreviewTest, 'testedSha'> | undefined, headSha: string): boolean => test?.testedSha === headSha

/** New commits came after the test, and no fix of it waits to be tested again by itself. */
export const isOldTest = (view: { test: Pick<PreviewTest, 'testedSha' | 'phase'> | null; lines: readonly Pick<Line, 'state'>[]; working: boolean }, headSha: string): boolean =>
  view.test !== null && view.test.phase === 'testing' && !view.working && !isOnHead(view.test, headSha) && !view.lines.some((line) => line.state === 'yellow')

type TabView = { test: PreviewTest | null; lines: readonly (Pick<Line, 'state'> & Partial<Pick<Line, 'fix'>>)[]; working: boolean; mergeEnabled: boolean; conflictFix?: ConflictFixShown | null }

export const bugsOf = (view: Pick<TabView, 'lines'>): string | null => {
  const bugs = view.lines.filter((line) => line.state === 'red').length
  return bugs > 0 ? plural(bugs, 'bug') : null
}

/** The name of its tab on the PR page: the result shows on every tab. */
export const previewTabLabel = (view: TabView, headSha: string): string => {
  const { test } = view
  const isFix = (stage: 'fixing' | 'pushed') => view.lines.some((line) => line.state === 'yellow' && line.fix?.stage === stage)
  const news = !test ? null : isFix('fixing') ? 'fixing' : view.working ? 'testing' : isFix('pushed') ? (view.conflictFix?.show === 'running' ? 'resolving conflicts' : test.retest?.stuck ? 'stopped' : 'waiting for preview') : (bugsOf(view) ?? (test.phase === 'blocked' || blockedByConflict(test) ? 'did not start' : isOldTest(view, headSha) ? 'older commit' : view.mergeEnabled ? 'passed' : null))
  return news ? `Preview test · ${news}` : 'Preview test'
}

const runsToday = (test: PreviewTest | undefined, now: number) => (test?.autoRuns ?? []).filter((at) => now - Date.parse(at) < DAY_MS)
export const autoRunsWith = (test: PreviewTest | undefined, now: number): string[] => [...runsToday(test, now), new Date(now).toISOString()]
const isCapped = (test: PreviewTest | undefined, now: number) => runsToday(test, now).length >= MAX_AUTO_TESTS_A_DAY

const waitsForBackend = (test: PreviewTest) => test.phase === 'blocked' && test.checks.every((check) => check.ok || check.name === 'backend') && test.checks.some((check) => check.name === 'backend' && !check.ok)

const backendPrs = (test: PreviewTest): number[] => [...(test.checks.find((check) => check.name === 'backend')?.text ?? '').matchAll(/#(\d+)/g)].map(([, number]) => Number(number))

// Merged is not on demo yet: a test in that half hour would call the missing backend a bug.
const demoCatchesUp = (project: Pick<HubProject, 'prs'>, pr: HubPr, now: number): HubPr | null =>
  project.prs.find((other) => other.repo === pr.repo && other.state === 'merged' && other.mergedAt !== null && now - Date.parse(other.mergedAt) < DEMO_CATCHES_UP_MS && other.tickets.some((ticket) => pr.tickets.includes(ticket))) ?? null

const wantsTest = (project: Pick<HubProject, 'prs'>, pr: HubPr, tested: Tested | undefined, now: number): boolean => {
  const { test, jobs } = tested ?? { test: undefined, jobs: [] }
  if (!test) return true
  if (isWorking(test, jobs)) return false
  if (!isOnHead(test, pr.headSha)) {
    const isWaiting = test.phase === 'waiting' || linesOf(test, jobs).some((line) => line.fix?.stage === 'pushed')
    // A waiting test takes the new commit, and a pushed fix is tested again, both by themselves.
    return !isWaiting
  }
  if (!waitsForBackend(test) || now - Date.parse(test.startedAt) < AGAIN_MS) return false
  return !backendPrs(test).some((number) => project.prs.some((other) => other.repo === pr.repo && other.number === number && other.state === 'open'))
}

export interface AutoFacts {
  viewer: string
  now: number
  seen: Readonly<Record<string, SeenPr>>
  tested: Readonly<Record<string, Tested>>
  // PRs whose last try could not even start.
  waits: ReadonlySet<string>
}

const FRESH_CHECK_MS = 5 * 60_000
// One at a time: the tests share the machine, the demo and your Claude usage.
export const isTesting = (tested: Readonly<Record<string, Tested>>, now: number, but?: string): boolean =>
  Object.entries(tested).some(([key, { test, jobs }]) => key !== but && (isWorking(test, jobs) || (test.phase === 'checking' && now - Date.parse(test.startedAt) < FRESH_CHECK_MS)))

export const autoPreviewCandidates = (project: Pick<HubProject, 'ticket' | 'prs'>, facts: AutoFacts): Candidate[] => {
  if (isTesting(facts.tested, facts.now)) return []
  const next = project.prs.find((pr) => {
    const key = seenKey(pr)
    const entry = facts.seen[key]
    const tested = facts.tested[key]
    if (!mayBeTested(pr, facts.viewer) || facts.waits.has(key) || isCapped(tested?.test, facts.now)) return false
    const isNew = pr.status === 'ready' && entry?.sha === pr.headSha && entry.offered === 'yes' && entry.settledAt !== null && !entry.old
    // Commits that came after its test: once more before the merge, not on every push while you review.
    const isLast = pr.status === 'approved' && tested !== undefined && tested.test.runs.length > 0 && !isOnHead(tested.test, pr.headSha)
    return (isNew || isLast) && demoCatchesUp(project, pr, facts.now) === null && wantsTest(project, pr, tested, facts.now)
  })
  if (!next) return []
  return [
    {
      key: `preview-test:${seenKey(next)}:${next.headSha}`,
      action: 'preview-test',
      project: project.ticket,
      subject: `#${next.number}`,
      title: `Test #${next.number} on its preview`,
      why: next.status === 'approved' ? 'new commits came after its last test' : 'it is ready, and you review it after the test',
      doing: { type: 'preview-test', repo: next.repo, number: next.number, sha: next.headSha },
      countsAsRun: false,
    },
  ]
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const firstPart = (text: string) => text.split(/\.\s/)[0].replace(/\.$/, '').slice(0, 160)

const resultOf = ({ test, jobs }: Tested, now: number): PreviewFact => {
  const untested = (note: string): PreviewFact => ({ state: 'untested', note })
  const lines = linesOf(test, jobs)
  const count = (state: Line['state']) => lines.filter((line) => line.state === state).length
  const last = jobs.reduce((latest, job) => (job.createdAt > latest ? job.createdAt : latest), test.startedAt)
  if (test.retest?.stuck && !isWorking(test, jobs) && lines.some((line) => line.fix?.stage === 'pushed')) return untested(test.retest.check.conflict ? 'fixed, but it has merge conflicts' : 'fixed, but its new preview was not built')
  const isMoving = isWorking(test, jobs) || count('yellow') > 0 || test.phase === 'checking' || (test.phase === 'waiting' && !blockedByConflict(test))
  if (isMoving) return now - Date.parse(last) > HOLD_MS ? untested('the test still runs') : { state: 'running', note: count('yellow') > 0 ? 'Claude fixes what the test found' : test.phase === 'waiting' ? 'waits for its preview' : 'Claude tests it on its preview' }
  if (blockedByConflict(test)) return untested('it has merge conflicts')
  if (test.phase === 'blocked') return untested(firstPart(test.checks.find((check) => !check.ok)?.text ?? 'the test did not start'))
  if (test.phase === 'stopped') return untested('you stopped the test')
  if (count('red') > 0) return { state: 'bugs', note: plural(count('red'), 'bug') }
  const run = jobs.filter((job) => test.runs.includes(job.id)).at(-1)
  if (run?.state === 'failed') return untested(`the test could not finish: ${firstPart(run.answer ?? '') || 'it gave no reason'}`)
  const good = count('green') + count('not-a-bug')
  if (lines.length === 0) return untested('the test gave no result')
  return good === lines.length ? { state: 'passed', note: `${good} of ${lines.length} pass` } : untested(`only ${good} of ${lines.length} could be tested`)
}

export interface FactInput {
  headSha: string
  gate: PreReviewFact | undefined
  entry: SeenPr | undefined
  tested: Tested | undefined
  // Autopilot tests it without asking, and looked at this project a moment ago.
  byItself: boolean
  now: number
}

/** What the test says about a PR you have not started to review. Null: this test has nothing to do with it. */
export const previewFactOf = ({ headSha, gate, entry, tested, byItself, now }: FactInput): PreviewFact | null => {
  const isBeingTested = tested && (isOnHead(tested.test, headSha) || isWorking(tested.test, tested.jobs) || tested.test.phase === 'waiting' || linesOf(tested.test, tested.jobs).some((line) => line.fix?.stage === 'pushed'))
  if (tested && isBeingTested) {
    const result = resultOf(tested, now)
    const isLate = result.state === 'running' && entry?.sha === headSha && entry.settledAt !== null && tested.test.phase === 'waiting' && now - Date.parse(entry.settledAt) > HOLD_MS
    return isLate ? { state: 'untested', note: 'its preview takes too long' } : result
  }
  const isNext = byItself && gate !== undefined && gate.checks !== 'failed' && entry?.sha === headSha && entry.offered === 'yes' && !entry.old
  if (!isNext) return tested ? { state: 'untested', note: 'the test ran on an older commit' } : null
  if (isCapped(tested?.test, now)) return { state: 'untested', note: `it was tested ${MAX_AUTO_TESTS_A_DAY} times today already` }
  if (entry.settledAt === null) return { state: 'running', note: 'Claude checks the code first, then tests it on its preview' }
  if (now - Date.parse(entry.settledAt) > HOLD_MS) return { state: 'untested', note: 'the test did not start within 2 hours' }
  return { state: 'running', note: 'the test on its preview starts soon' }
}
