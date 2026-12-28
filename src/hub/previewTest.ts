import { type DevtestBug, type Media, bugMedia, parseDevtest, safeMediaFile } from './devtest'
import { treeRows } from './hub'
import type { JobKind, JobRequest } from './jobs'
import type { FixAnswer } from './mergeDecision'
import { copyFileCommand } from '../lib/sshCommand'

// A mono frontend PR is dev tested on its own preview (pr-N.preview.anchor-hq.io) between your approval and the merge.

export const PREVIEW_MARKER = '<!-- fe-preview-comment -->'
export const PREVIEW_REPO = 'anchor-g/mono'
const PREVIEW_BOT = 'github-actions[bot]'
const PREVIEW_URL = /https:\/\/pr-(\d+)\.preview\.anchor-hq\.io\b/

export const previewUrlOf = (number: number): string => `https://pr-${number}.preview.anchor-hq.io`

export interface RawComment {
  body?: string | null
  user?: { login?: string | null } | null
  created_at?: string
  updated_at?: string
}

export interface PreviewComment {
  url: string
  updatedAt: string
}

// Only the workflow's own comment counts, and only when its link is this PR's preview.
export const parsePreviewComment = (comments: readonly RawComment[], number: number): PreviewComment | null => {
  const found = comments.filter((comment) => comment.user?.login === PREVIEW_BOT && (comment.body ?? '').includes(PREVIEW_MARKER)).at(-1)
  const link = PREVIEW_URL.exec(found?.body ?? '')
  if (!found || !link || Number(link[1]) !== number) return null
  return { url: previewUrlOf(number), updatedAt: found.updated_at ?? found.created_at ?? '' }
}


export type CheckName = 'backend' | 'preview' | 'reachable' | 'token'

export interface Check {
  name: CheckName
  ok: boolean
  text: string
  // Your Test anyway: the check failed and you started it all the same.
  skipped?: boolean
  conflict?: boolean
}

export const CHECK_LABEL: Record<CheckName, string> = { backend: 'Backend merged', preview: 'Preview is current', reachable: 'Preview reachable', token: 'Backoffice token' }

export interface SiblingPr {
  repo: string
  number: number
  title: string
  state: 'open' | 'closed' | 'merged'
  tickets: string[]
  parent: number | null
}

const BACKEND_PATH = /^(go|node-services)\//
// Docs, tests and the lint baseline under go/ or node-services/ never reach demo's backend: a frontend PR often carries the spec or a test.
const NOT_RUNTIME = /(\.md$|_test\.go$|\.(test|spec)\.[cm]?[jt]sx?$|^go\/lint-ratchet\.json$)/
const FRONTEND_PATH = /^packages\//

export const isBackendChange = (files: readonly string[]): boolean => files.some((file) => BACKEND_PATH.test(file) && !NOT_RUNTIME.test(file))

// The preview runs against demo's backend, so a PR with backend code of its own cannot be tested on it. files: null when GitHub did not say.
export const offersPreviewTest = (repo: string, comment: PreviewComment | null, files: readonly string[] | null): boolean =>
  repo.toLowerCase() === PREVIEW_REPO && comment !== null && files !== null && files.some((file) => FRONTEND_PATH.test(file)) && !isBackendChange(files)

export type MergeStage = 'merging' | 'merged' | null

// The same facts the status bar reads: only a queued merge is "Merging"; a stopped one gives the buttons back.
export const mergeStageOf = (facts: { state: string; merge?: { state: string } | null }): MergeStage => (facts.state === 'merged' ? 'merged' : facts.merge?.state === 'queued' ? 'merging' : null)

export interface CardActions {
  edit: boolean
  stopTest: boolean
  testAgain: boolean
  merge: 'button' | 'merging' | 'merged' | null
}

export const cardActionsOf = (input: { stage: MergeStage; offered: boolean; mine: boolean; working: boolean; phase: PreviewTest['phase']; conflict: boolean; yellow: boolean }): CardActions => {
  const { stage, offered, working, phase } = input
  if (stage === 'merged') return { edit: false, stopTest: false, testAgain: false, merge: 'merged' }
  const open = stage === null && offered
  return {
    edit: open,
    stopTest: working || phase === 'waiting',
    testAgain: open && (phase === 'blocked' || input.conflict || phase === 'stopped' || (!working && phase === 'testing' && !input.yellow)),
    merge: stage === 'merging' ? 'merging' : open && input.mine ? 'button' : null,
  }
}

interface MergeFacts {
  stage: MergeStage
  tested: boolean
  mergeEnabled: boolean
  notGreen: number
  // New commits came after the test.
  stale?: boolean
}

const linesWord = (count: number) => `${count} ${count === 1 ? 'line' : 'lines'}`
const QUEUE_LIKE_ANY = 'Merge anyway? It goes to the merge queue like any PR.'

// You can always merge without the preview test, through the merge queue like any PR; with a test not all green the page asks first.
export const untestedMergeOf = (facts: MergeFacts & { offered: boolean; mine: boolean }): { label: 'Merge without testing' | 'Merge anyway'; confirm: string | null } | null => {
  if (facts.stage !== null || !facts.mine || !facts.offered) return null
  if (!facts.tested) return { label: 'Merge without testing', confirm: null }
  if (facts.mergeEnabled) return null
  return { label: 'Merge anyway', confirm: `${facts.notGreen > 0 ? `${linesWord(facts.notGreen)} ${facts.notGreen === 1 ? 'is' : 'are'} not green.` : facts.stale ? 'New commits came after its test.' : 'The preview test has not finished.'} ${QUEUE_LIKE_ANY}` }
}

export const mergeNoteOf = (facts: MergeFacts): string | null => {
  if (facts.stage === null) return null
  const verb = facts.stage === 'merging' ? 'Merging' : 'Merged'
  if (!facts.tested) return `${verb} without the preview test`
  if (facts.mergeEnabled) return null
  return facts.notGreen > 0 ? `${verb} with ${linesWord(facts.notGreen)} not green` : `${verb} before the preview test finished`
}

export const notGreenOf = (lines: readonly Pick<Line, 'state'>[]): number => lines.filter((line) => line.state !== 'green' && line.state !== 'not-a-bug').length

// The preview runs against demo's backend, so only an open PR of the same ticket can be missing there. A closed one was given up.
// Only the ones before this PR in the project's order (the "PR n of m" of its page) count: that includes the PR it is stacked on, and leaves out the slices planned after it.
// When this PR has no place in that order, every open one of the ticket counts.
export const siblingsToCheck = (self: Pick<SiblingPr, 'repo' | 'number' | 'tickets'>, prs: readonly SiblingPr[]): SiblingPr[] => {
  const sameRepo = (pr: Pick<SiblingPr, 'repo'>) => pr.repo.toLowerCase() === self.repo.toLowerCase()
  const order = treeRows(prs.filter((pr) => sameRepo(pr) && pr.state !== 'closed')).map((row) => row.pr.number)
  const at = order.indexOf(self.number)
  const before = (pr: SiblingPr) => at < 0 || order.indexOf(pr.number) < at
  return prs.filter((pr) => sameRepo(pr) && pr.number !== self.number && pr.state === 'open' && pr.tickets.some((ticket) => self.tickets.includes(ticket)) && before(pr))
}

// filesOf: the changed paths of each sibling, or null when GitHub did not say. Not knowing is not "merged".
export const backendCheck = (siblings: readonly SiblingPr[], filesOf: Readonly<Record<number, readonly string[] | null>>): Check => {
  const unread = siblings.filter((pr) => !filesOf[pr.number])
  if (unread.length > 0) return { name: 'backend', ok: false, text: `Could not read the files of ${unread.map((pr) => `#${pr.number}`).join(', ')}` }
  const open = siblings.filter((pr) => isBackendChange(filesOf[pr.number] ?? []))
  if (open.length > 0) return { name: 'backend', ok: false, text: `Backend not merged: ${open.map((pr) => `#${pr.number} ${pr.title}`).join(', ')}. The preview uses demo's backend.` }
  return { name: 'backend', ok: true, text: 'No open backend PR comes before this one' }
}

// Test anyway: only the backend check gives way to your click, and it stays on the run as skipped.
export const skipBackendCheck = (check: Check): Check => (check.name !== 'backend' || check.ok ? check : { ...check, ok: true, skipped: true, text: `Backend check skipped by you. ${check.text}` })

export const checksBlock = (checks: readonly Check[], preview: 'start' | 'wait' | 'block'): boolean => preview === 'block' || checks.some((check) => check.name !== 'preview' && !check.ok)

export interface PreviewRun {
  head_sha: string
  status: string
  conclusion: string | null
  created_at: string
}

export type PreviewState = 'current' | 'building' | 'failed' | 'missing'

// The Frontend Preview workflow builds the PR's head commit and uploads it; its run for that commit says whether the preview shows it.
export const previewStateOf = (runs: readonly PreviewRun[], headSha: string): PreviewState => {
  const latest = runs.filter((run) => run.head_sha === headSha).sort((left, right) => right.created_at.localeCompare(left.created_at))[0]
  if (!latest) return 'missing'
  if (latest.status !== 'completed') return 'building'
  return latest.conclusion === 'success' ? 'current' : 'failed'
}

export const PREVIEW_POLL_MS = 30_000
export const PREVIEW_WAIT_MS = 30 * 60_000

const short = (sha: string) => sha.slice(0, 7)

export type Mergeable = 'clean' | 'conflicting' | 'unknown'

// GitHub REST: mergeable is null while GitHub still works it out.
export const mergeableOf = (pr: { mergeable?: boolean | null; mergeable_state?: string | null }): Mergeable =>
  pr.mergeable === false || pr.mergeable_state === 'dirty' ? 'conflicting' : pr.mergeable === true ? 'clean' : 'unknown'

// The commit the preview shows now: the newest successful build of another commit.
export const liveShaOf = (runs: readonly PreviewRun[], headSha: string): string | null =>
  runs
    .filter((run) => run.head_sha !== headSha && run.status === 'completed' && run.conclusion === 'success')
    .sort((left, right) => right.created_at.localeCompare(left.created_at))[0]?.head_sha ?? null

export interface PrFacts {
  number: number
  base: string
  mergeable: Mergeable
  liveSha: string | null
}

// GitHub runs no pull_request workflow while a PR has merge conflicts, so its head commit never gets a preview build.
export const previewDecision = (state: PreviewState, sha: string, waitingSince: string | null, now: number, pr: PrFacts | null = null): { do: 'start' | 'wait' | 'block'; check: Check } => {
  if (state === 'current') return { do: 'start', check: { name: 'preview', ok: true, text: `The preview runs ${short(sha)}` } }
  const live = pr?.liveSha && pr.liveSha !== sha ? `. The live preview is ${short(pr.liveSha)}.` : ''
  if (state === 'failed') return { do: 'block', check: { name: 'preview', ok: false, text: `The preview build of ${short(sha)} failed${live}` } }
  if (state === 'missing' && pr?.mergeable === 'conflicting')
    return { do: 'wait', check: { name: 'preview', ok: false, conflict: true, text: `#${pr.number} has merge conflicts with ${pr.base}, so GitHub won't build a preview of ${short(sha)}${live || '.'} Fix the conflicts and push. The test starts by itself once the preview is built.` } }
  const since = waitingSince ? Date.parse(waitingSince) : now
  if (now - since >= PREVIEW_WAIT_MS) return { do: 'block', check: { name: 'preview', ok: false, text: `The preview did not run ${short(sha)} within ${PREVIEW_WAIT_MS / 60_000} min${live}` } }
  return { do: 'wait', check: { name: 'preview', ok: false, text: `${state === 'building' ? `Waiting for the preview to build ${short(sha)}` : `Waiting for the preview build of ${short(sha)} to start`}${live}` } }
}

const isConflict = (checks: readonly Check[]) => checks.some((check) => check.name === 'preview' && check.conflict === true)

// The wait for the preview counts from when the conflict was gone, not from your click.
export const waitingSinceAfter = (before: readonly Check[], preview: Check, waitingSince: string | null, now: number): string | null =>
  isConflict(before) && !preview.conflict ? new Date(now).toISOString() : waitingSince

// Still watched, so a rebased head commit starts it by itself, but nothing moves until you rebase.
export const blockedByConflict = (test: Pick<PreviewTest, 'phase' | 'checks'>): boolean => test.phase === 'waiting' && isConflict(test.checks)

const PHASE_WORDS: Record<PreviewTest['phase'], string> = { checking: 'Checking before it starts', waiting: 'Waiting for the preview', blocked: 'Did not start', testing: '', stopped: 'Stopped' }

export const phaseWords = (test: Pick<PreviewTest, 'phase' | 'checks'>): string => (blockedByConflict(test) ? 'Blocked: merge conflicts' : PHASE_WORDS[test.phase])

// A plain GET of the preview from the machine the test runs on, before anything starts.
export const reachCheck = (machine: string, answer: { ok: boolean; detail?: string } | null): Check =>
  answer?.ok ? { name: 'reachable', ok: true, text: `The preview answers on ${machine}` } : { name: 'reachable', ok: false, text: `Preview not reachable from ${machine}${answer?.detail ? ` (${answer.detail})` : ''}` }

export const TOKEN_FILE = '~/.pr-review/demo-backoffice-token'

// The demo script opens the flag with this token. Only whether the file is there is ever asked; the app never runs the copy.
export const tokenCheck = (machine: { name: string; host: string }, answer: { ok: boolean } | null, holders: readonly { name: string; host: string }[]): Check => {
  if (answer?.ok) return { name: 'token', ok: true, text: `The demo Backoffice token is on ${machine.name}` }
  if (!answer) return { name: 'token', ok: false, text: `Could not check the demo Backoffice token on ${machine.name}` }
  const missing = `No demo Backoffice token on ${machine.name}, so Claude can't turn the feature flag on.`
  const from = holders[0]
  if (!from) return { name: 'token', ok: false, text: `${missing} No known machine has one: it goes in ${TOKEN_FILE} on ${machine.name}, readable only by you.` }
  return { name: 'token', ok: false, text: `${missing} Copy it from a machine that has one: ${copyFileCommand(from.host, machine.host, TOKEN_FILE)}` }
}

export interface PreviewTest {
  pr: string
  repo: string
  number: number
  // The project the jobs belong to, and the ticket the fix commits name.
  ticket: string
  prTicket: string
  title: string
  url: string
  branch: string
  mine: boolean
  // The machine its local Playwright runs on, by name.
  machine: string
  phase: 'checking' | 'waiting' | 'blocked' | 'testing' | 'stopped'
  checks: Check[]
  waitingSince: string | null
  // The head commit the latest run was started on.
  testedSha: string
  runs: string[]
  added: { id: string; title: string }[]
  removed: string[]
  notBug: string[]
  fixes: { case: string; job: string; at: string }[]
  startedAt: string
  // This test started by itself, and when those of the last day did.
  auto?: true
  autoRuns?: string[]
  // Your Fix conflicts with Claude: the merge queue's own conflict fix, run in the PR's session. run is the key of that run.
  conflictFix?: ConflictFix | null
  // The job that made its two videos, and the commit they show. An empty job: the PR was merged or closed before they could start.
  videos?: { job: string; sha: string } | null
  // What a pushed fix waits for before it is tested again.
  retest?: RetestWait | null
}

export interface RetestWait {
  sha: string
  since: string
  check: Check
  // It does not go on by itself.
  stuck: boolean
}

export interface ConflictFix {
  run: string
  id: string
  state: 'running' | 'pushed' | 'failed'
  note: string
  at: string
}

export type ConflictFixShown = { show: 'offer' } | { show: 'running'; run: string } | { show: 'failed' | 'pushed'; note: string; run: string }

// What the conflicting Preview is current line offers. Only your own PR: the merge queue fixes only those. runningNow: the run is still going.
export const conflictFixShown = (test: PreviewTest, runningNow: boolean): ConflictFixShown | null => {
  const fix = test.conflictFix
  if (!test.mine) return null
  if (fix?.state === 'running' && runningNow) return { show: 'running', run: fix.run }
  if (test.phase === 'testing') {
    if (!test.retest?.check.conflict) return null
    // A conflict that was fixed before this fix is another one.
    if (fix && fix.at < test.retest.since) return { show: 'offer' }
  } else if ((test.phase !== 'waiting' && test.phase !== 'blocked') || !isConflict(test.checks)) return null
  if (fix?.state === 'running') return { show: 'failed', note: 'Claude ended without an answer. Test again.', run: fix.run }
  if (fix) return { show: fix.state, note: fix.note, run: fix.run }
  return { show: 'offer' }
}

export const conflictFixOutcome = (answer: FixAnswer | null, raw: string): { state: 'pushed' | 'failed'; note: string } => {
  const said = (text: string) => `${text} ${answer?.summary.trim() ?? ''}`.trim()
  if (!answer) return { state: 'failed', note: `Claude could not merge the base branch in: ${raw.trim().slice(0, 200) || 'no answer'}` }
  if (answer.result === 'pushed') return { state: 'pushed', note: said(answer.logicChanged ? 'Claude merged the base branch in and pushed, and it changes behaviour: review it.' : 'Claude merged the base branch in and pushed.') }
  if (answer.result === 'blocked') return { state: 'failed', note: said('Somebody works in the folder of this PR, so Claude changed nothing. Try again later.') }
  if (answer.result === 'hook-blocked') return { state: 'failed', note: said('Claude stopped: a check before the commit failed on files this PR does not change.') }
  return { state: 'failed', note: said('Claude stopped: resolving it needs a decision from you.') }
}

export interface PreviewJob {
  id: string
  kind: JobKind | string
  state: 'queued' | 'running' | 'done' | 'failed'
  stopped?: boolean
  createdAt: string
  finishedAt: string | null
  input: Record<string, string>
  result: Record<string, unknown> | null
  answer?: string | null
  // While a run works: what it wrote so far, as [case:…] lines.
  live?: LiveCases | null
}

export interface LiveCases {
  planned: { id: string; title: string }[]
  passed: string[]
  bugs: Record<string, string>
  setup: Record<string, string>
}

const CASE_LINE = /^\[case(-pass|-bug|-setup)?:([A-Za-z0-9_-]{1,20})\][ \t]*(.*)$/gm

// The run writes its case list before any test runs, then one line per result, so the page can show it grey and fill it in.
export const liveCases = (texts: readonly string[]): LiveCases => {
  const planned = new Map<string, string>()
  const passed = new Set<string>()
  const bugs: Record<string, string> = {}
  const setup: Record<string, string> = {}
  for (const text of texts)
    for (const [, mark, id, words] of text.matchAll(CASE_LINE)) {
      const said = words.trim().slice(0, 200)
      if (!mark) planned.set(id, said || planned.get(id) || id)
      else {
        passed.delete(id)
        delete bugs[id]
        delete setup[id]
        if (mark === '-pass') passed.add(id)
        else if (mark === '-bug') bugs[id] = said
        else setup[id] = said
      }
    }
  return { planned: [...planned].map(([id, title]) => ({ id, title })), passed: [...passed], bugs, setup }
}

export const caseLineRule = (ids: string): string =>
  `Write the case list first, before any test runs, one line on its own per case, exactly "[case:TC-001] one line: what the user does and what they should see"${ids}. While the tests run, write "[case-pass:TC-001]" when one passes and "[case-bug:TC-001] what went wrong, one line" when it found a bug. The app shows these lines while you work.`

// setup: the environment kept the run from testing it (no Backoffice token, a flag it could not open, a failed login). Never a bug to fix in the PR.
export type LineState = 'grey' | 'green' | 'red' | 'yellow' | 'setup' | 'not-a-bug'

export interface LineFix {
  job: string
  stage: 'fixing' | 'pushed' | 'retesting' | 'retested' | 'failed'
  commit: string
  at: string
  doneAt: string | null
  // The run that tests it again.
  retest: string | null
  retestAt: string | null
  retestDoneAt: string | null
  retestFailed: boolean
}

export interface Line {
  id: string
  title: string
  state: LineState
  note: string
  bug: DevtestBug | null
  // The run whose pictures belong to this line.
  jobId: string | null
  media: Media[]
  fix: LineFix | null
  added: boolean
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null) : [])

const isBusy = (job: Pick<PreviewJob, 'state'>) => job.state === 'queued' || job.state === 'running'

const setupCases = (result: Record<string, unknown> | null): Set<string> => {
  const report = parseDevtest(result)
  const raw = list(result?.cases)
  return new Set((report?.cases ?? []).filter((entry, at) => !entry.passed && text(raw[at]?.kind) === 'setup').map((entry) => entry.id))
}

// Each bug names its case; an older answer without it takes the failed cases in order, never a setup problem.
const bugsByCase = (result: Record<string, unknown> | null): Map<string, DevtestBug> => {
  const report = parseDevtest(result)
  const raw = list(result?.bugs).filter((entry) => text(entry.title) !== '')
  const setup = setupCases(result)
  const failed = (report?.cases ?? []).filter((entry) => !entry.passed && !setup.has(entry.id)).map((entry) => entry.id)
  const found = new Map<string, DevtestBug>()
  report?.bugs.forEach((bug, at) => {
    const id = text(raw[at]?.case) || failed.find((candidate) => !found.has(candidate))
    if (id && !found.has(id)) found.set(id, bug)
  })
  return found
}

export const fixCommitOf = (job: Pick<PreviewJob, 'state' | 'result'>): string => (job.state === 'done' && job.result?.pushed === true ? text(job.result.commit) : '')

const waitNote = (wait: RetestWait | null | undefined): string => (wait?.stuck ? `fixed · not tested again: ${wait.check.conflict ? 'merge conflicts' : 'no new preview'}` : 'fixed · waiting for the new preview')

export const linesOf = (test: PreviewTest, jobs: readonly PreviewJob[]): Line[] => {
  const byId = new Map(jobs.map((job) => [job.id, job]))
  const runs = test.runs.flatMap((id) => byId.get(id) ?? [])
  const lines = new Map<string, Line>()
  const put = (id: string, change: Partial<Line> & { title?: string }) => {
    const before = lines.get(id) ?? { id, title: change.title || id, state: 'grey' as const, note: '', bug: null, jobId: null, media: [], fix: null, added: false }
    lines.set(id, { ...before, ...change, title: change.title || before.title })
  }
  for (const run of runs) {
    const report = run.state === 'done' ? parseDevtest(run.result) : null
    if (report) {
      const bugs = bugsByCase(run.result)
      const setup = setupCases(run.result)
      for (const entry of report.cases) {
        if (setup.has(entry.id)) {
          put(entry.id, { title: entry.title, state: 'setup', note: entry.note || 'the test could not run here', bug: null, jobId: run.id, media: entry.media })
          continue
        }
        const bug = entry.passed ? null : (bugs.get(entry.id) ?? null)
        put(entry.id, { title: entry.title, state: entry.passed ? 'green' : 'red', note: entry.passed ? entry.note : bug?.summary || entry.note, bug, jobId: run.id, media: uniqueMedia([...(bug ? bugMedia(bug) : []), ...entry.media]) })
      }
      continue
    }
    for (const planned of run.live?.planned ?? []) {
      const passed = run.live?.passed.includes(planned.id)
      const bug = run.live?.bugs[planned.id]
      const setup = run.live?.setup?.[planned.id]
      if (setup !== undefined) put(planned.id, { title: planned.title, state: 'setup', note: setup, bug: null, jobId: run.id, media: [] })
      else if (passed) put(planned.id, { title: planned.title, state: 'green', note: '', bug: null, jobId: run.id, media: [] })
      else if (bug !== undefined) put(planned.id, { title: planned.title, state: 'red', note: bug, bug: null, jobId: run.id, media: [] })
      else if (isBusy(run)) put(planned.id, { title: planned.title, state: 'grey', note: lines.has(planned.id) ? 'testing again' : 'not tested yet' })
      else put(planned.id, { title: planned.title })
    }
  }
  for (const added of test.added) if (!lines.has(added.id)) put(added.id, { title: added.title, state: 'grey', note: 'added · tested in the next run', added: true })
  for (const fix of test.fixes) {
    const line = lines.get(fix.case)
    const job = byId.get(fix.job)
    if (!line || !job) continue
    const commit = fixCommitOf(job)
    const doneAt = job.finishedAt ?? job.createdAt
    const after = runs.find((run) => run.createdAt > doneAt && run.input.only?.split('\n').some((entry) => entry.startsWith(`${fix.case}:`)))
    const told = (stage: LineFix['stage']): LineFix => ({ job: job.id, stage, commit, at: fix.at, doneAt: job.finishedAt, retest: after?.id ?? null, retestAt: after?.createdAt ?? null, retestDoneAt: after?.finishedAt ?? null, retestFailed: after?.state === 'failed' })
    // The run says nothing about this case yet: what the line shows is still the old result.
    const isUnsaid = after !== undefined && isBusy(after) && !after.live?.passed.includes(fix.case) && after.live?.bugs[fix.case] === undefined && after.live?.setup?.[fix.case] === undefined
    if (isBusy(job)) put(fix.case, { state: 'yellow', note: 'fixing in this PR…', fix: told('fixing') })
    else if (!commit) put(fix.case, { state: 'red', note: `The fix did not go through: ${text(job.result?.summary) || (job.answer ?? '').split('\n')[0] || 'no commit was pushed'}`.slice(0, 300), fix: told('failed') })
    else if (!after) put(fix.case, { state: 'yellow', note: waitNote(test.retest), fix: told('pushed') })
    else if (isUnsaid) put(fix.case, { state: 'yellow', note: 'retesting', fix: told('retesting') })
    else put(fix.case, { fix: told('retested') })
  }
  for (const id of test.notBug) {
    const line = lines.get(id)
    if (line && canMarkNotBug(line)) put(id, { state: 'not-a-bug', note: 'marked Not a bug' })
  }
  return [...lines.values()].filter((line) => !test.removed.includes(line.id))
}

const uniqueMedia = (media: readonly Media[]): Media[] => media.filter((entry, at) => media.findIndex((other) => other.file === entry.file) === at)

const namedFor = (id: string, file: string) => file.toLowerCase().startsWith(id.toLowerCase()) && /^[-_.]/.test(file.slice(id.length))

// Pictures the run saved in its folder under a case's id but did not list in its answer still belong to that case's line.
export const withFoundMedia = (lines: readonly Line[], found: Readonly<Record<string, readonly string[]>>): Line[] =>
  lines.map((line) => {
    const files = line.jobId && line.state !== 'grey' ? (found[line.jobId] ?? []) : []
    const extra = files.filter((file) => safeMediaFile(file) && namedFor(line.id, file) && !line.media.some((media) => media.file === file))
    return extra.length > 0 ? { ...line, media: [...line.media, ...extra.map((file) => ({ file, caption: '' }))] } : line
  })

export interface GalleryPicture {
  jobId: string
  file: string
  caption: string
  line: string
  state: LineState
}

// Every picture of the run in one place, in list order, each saying which line it proves.
export const galleryOf = (lines: readonly Line[]): GalleryPicture[] =>
  lines.flatMap((line) =>
    line.jobId ? line.media.map((media) => ({ jobId: line.jobId as string, file: media.file, caption: `${line.id} · ${line.title}${media.caption ? `: ${media.caption}` : ''}`, line: line.id, state: line.state })) : [],
  )

export const canMarkNotBug = (line: Pick<Line, 'state'>): boolean => line.state === 'red' || line.state === 'setup'

export const isWorking = (test: PreviewTest, jobs: readonly PreviewJob[]): boolean => {
  const ids = new Set([...test.runs, ...test.fixes.map((fix) => fix.job)])
  return jobs.some((job) => ids.has(job.id) && isBusy(job))
}

export const mergeEnabled = (lines: readonly Line[], working: boolean): boolean => !working && lines.length > 0 && lines.every((line) => line.state === 'green' || line.state === 'not-a-bug')

export const scoreOf = (lines: readonly Line[]): string => {
  if (lines.length === 0) return ''
  const count = (state: LineState) => lines.filter((line) => line.state === state).length
  const bugs = count('red')
  const setup = count('setup')
  const fixing = lines.filter((line) => line.state === 'yellow' && line.fix?.stage === 'fixing').length
  const pushed = lines.filter((line) => line.state === 'yellow' && line.fix?.stage === 'pushed').length
  const again = count('yellow') - fixing - pushed
  const yellow = [fixing > 0 ? `${fixing} being fixed` : '', pushed > 0 ? `${pushed} fixed, not tested again yet` : '', again > 0 ? `${again} retesting` : '']
  return [`${count('green')} of ${lines.length} pass`, bugs > 0 ? `${bugs} bug${bugs === 1 ? '' : 's'}` : '', setup > 0 ? `${setup} setup problem${setup === 1 ? '' : 's'}` : '', ...yellow, count('not-a-bug') > 0 ? `${count('not-a-bug')} not a bug` : ''].filter(Boolean).join(' · ')
}

export const PREVIEW_TEST: JobKind = 'preview-test'
export const PREVIEW_FIX: JobKind = 'preview-fix'

export const previewSubject = (pr: string): string => `preview:${pr}`

const caseList = (lines: readonly { id: string; title: string }[]) => lines.map((line) => `${line.id}: ${line.title}`).join('\n')

// What a run is told: the PR, its preview, and what you changed in the list since.
export const runRequest = (test: PreviewTest, sha: string, lines: readonly Line[] = [], only: readonly Line[] | null = null): JobRequest => ({
  kind: PREVIEW_TEST,
  subject: previewSubject(test.pr),
  input: {
    pr: test.pr,
    number: String(test.number),
    title: test.title,
    branch: test.branch,
    sha,
    url: test.url,
    prTicket: test.prTicket,
    ...(only ? { only: caseList([...only, ...test.added.filter((added) => !lines.some((line) => line.id === added.id && !line.added))]) } : test.added.length > 0 ? { also: caseList(test.added) } : {}),
    ...(test.removed.length > 0 ? { skip: test.removed.join(', ') } : {}),
  },
})

// The one automatic step: after a fix you clicked is pushed and the preview runs a newer commit, the fixed lines and the green ones run again.
// It only ever asks for a preview dev test; feature E2E never starts by itself.
export const retestRequest = (test: PreviewTest, jobs: readonly PreviewJob[], preview: { state: PreviewState; headSha: string }): JobRequest | null => {
  if (test.phase !== 'testing' || isWorking(test, jobs)) return null
  if (preview.state !== 'current' || preview.headSha === test.testedSha) return null
  const lines = linesOf(test, jobs)
  const waiting = lines.filter((line) => line.fix?.stage === 'pushed')
  if (waiting.length === 0) return null
  const green = lines.filter((line) => line.state === 'green')
  return runRequest(test, preview.headSha, lines, [...waiting, ...green])
}

// Your Retest this line on a setup problem, once you fixed what was missing: only that line runs again, on the commit it was tested on.
export const lineRetestRequest = (test: PreviewTest, jobs: readonly PreviewJob[], id: string, headSha: string): JobRequest | string => {
  if (isWorking(test, jobs)) return 'Wait until the test has finished'
  const lines = linesOf(test, jobs)
  const line = lines.find((candidate) => candidate.id === id)
  if (line?.state !== 'setup') return 'Only a setup problem is retested on its own'
  if (headSha !== test.testedSha) return 'The PR has a new commit since this test: Test again'
  const request = runRequest(test, headSha, lines, [line])
  return { ...request, input: { ...request.input, reason: 'setup' } }
}

export interface FixInput {
  test: PreviewTest
  line: Line
  context: string
  pushTool: string
}

export const fixRequest = ({ test, line, context, pushTool }: FixInput): JobRequest => ({
  kind: PREVIEW_FIX,
  subject: `preview-fix:${test.pr}:${line.id}`,
  input: { pr: test.pr, number: String(test.number), branch: test.branch, prTicket: test.prTicket, case: line.id, title: line.title, bug: context, pushTool, ...(line.jobId ? { from: line.jobId } : {}) },
})

// Fixes of one PR push to one branch, so they wait for each other.
export const previewLaneOf = (job: { kind: string; subject: string; input: Record<string, string> }): string | null => (job.kind === PREVIEW_FIX ? `preview-fix:${job.input.pr ?? job.subject}` : null)

export const reviewCommentOf = (line: Line): string =>
  [`Found by the dev test on the preview: ${line.title}`, line.bug?.actual && `What happens: ${line.bug.actual}`, line.bug?.expected && `Expected: ${line.bug.expected}`, !line.bug && line.note].filter(Boolean).join('\n')

export const nextAddedId = (test: Pick<PreviewTest, 'added'>): string => `A${test.added.reduce((most, added) => Math.max(most, Number(added.id.slice(1)) || 0), 0) + 1}`
