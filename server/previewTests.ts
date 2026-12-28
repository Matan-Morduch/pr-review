import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { autoRunsWith, isTesting, type SeenPr } from '../src/hub/autoPreview.ts'
import { bugContext } from '../src/hub/devtest.ts'
import type { HubPr } from '../src/hub/hub.ts'
import type { Job } from '../src/hub/jobs.ts'
import {
  backendCheck,
  blockedByConflict,
  canMarkNotBug,
  type Check,
  checksBlock,
  type ConflictFix,
  conflictFixOutcome,
  conflictFixShown,
  fixRequest,
  isBackendChange,
  isWorking,
  type Line,
  linesOf,
  lineRetestRequest,
  liveCases,
  liveShaOf,
  mergeableOf,
  mergeEnabled,
  nextAddedId,
  offersPreviewTest,
  parsePreviewComment,
  PREVIEW_POLL_MS,
  previewDecision,
  type PreviewJob,
  type PreviewState,
  type PreviewRun,
  previewStateOf,
  type PreviewTest,
  type RawComment,
  reachCheck,
  retestRequest,
  runRequest,
  scoreOf,
  siblingsToCheck,
  skipBackendCheck,
  tokenCheck,
  waitingSinceAfter,
  withFoundMedia,
} from '../src/hub/previewTest.ts'
import { fixProgressOf, retestWaitAfter } from '../src/hub/fixProgress.ts'
import { videoRequest, type VideosShown, videosShown, videosStartNow } from '../src/hub/previewVideos.ts'
import { parseFixAnswer } from '../src/hub/mergeDecision.ts'
import { formatPrRef, type PrRef } from '../src/lib/prRef.ts'
import { isPaused, noteRun } from './autopilot.ts'
import { currentRun, type OnFinish } from './claude.ts'
import { githubRest, loadHub } from './hub.ts'
import { addJob, allJobs, jobTexts, pump, stopJob } from './jobs.ts'
import { allMachines, isDown, type Machine, machineOfProject } from './machines.ts'
import { mediaFilesOf } from './media.ts'
import { fixConflictsFor } from './mergeQueue.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { getVoice } from './previewVideo.ts'
import { registerTimer } from './timers.ts'
import { runRemoteNode, syncTool } from './vm.ts'

const FILE = path.join(DATA_DIR, 'preview-tests.json')
const PUSH_TOOL = path.resolve('tools', 'push-pr-branch.cjs')
const COMMENT_KEEP_MS = 60_000
const REACH_TIMEOUT_MS = 10_000
const TICKET = /\b[A-Z][A-Z0-9]+-\d+\b/

interface Stored {
  tests: Record<string, PreviewTest>
  // The PRs that wait for a test by itself: see server/autoPreview.ts.
  seen: Record<string, SeenPr>
  // When the app first looked for them.
  autoSince?: string
}

const read = async (): Promise<Stored> => {
  const stored = (await readJson(FILE)) as Partial<Stored> | null
  return { ...stored, tests: stored?.tests ?? {}, seen: stored?.seen ?? {} }
}
export const previewStore = read

let writing: Promise<unknown> = Promise.resolve()
const change = (apply: (stored: Stored) => Stored): Promise<Stored> => {
  const next = writing.then(async () => {
    const after = apply(await read())
    await writeJson(FILE, after)
    return after
  })
  writing = next.catch(() => undefined)
  return next
}

const changeTest = (pr: string, apply: (test: PreviewTest) => PreviewTest) =>
  change((stored) => (stored.tests[pr] ? { ...stored, tests: { ...stored.tests, [pr]: apply(stored.tests[pr]) } } : stored))

export const changeSeen = (apply: (seen: Record<string, SeenPr>) => Record<string, SeenPr>, autoSince?: string) => change((stored) => ({ ...stored, seen: apply(stored.seen), ...(autoSince ? { autoSince } : {}) }))

interface GithubPr {
  title: string
  state: string
  merged?: boolean
  head: { ref: string; sha: string }
  base?: { ref: string }
  user: { login: string } | null
  mergeable?: boolean | null
  mergeable_state?: string | null
}

const repoOf = (ref: PrRef) => `${ref.owner}/${ref.repo}`

// Only this page asks, and the comment changes when the workflow runs: a minute is fresh enough. Kept in memory only.
const comments = new Map<string, { at: number; comment: ReturnType<typeof parsePreviewComment> }>()
const previewComment = async (ref: PrRef, fresh = false) => {
  const key = formatPrRef(ref)
  const kept = comments.get(key)
  if (kept && !fresh && Date.now() - kept.at < COMMENT_KEEP_MS) return kept.comment
  const found = parsePreviewComment(await githubRest<RawComment[]>(`/repos/${repoOf(ref)}/issues/${ref.number}/comments?per_page=100`), ref.number)
  comments.set(key, { at: Date.now(), comment: found })
  return found
}

const previewRuns = async (repo: string, sha: string) =>
  (await githubRest<{ workflow_runs?: PreviewRun[] }>(`/repos/${repo}/actions/workflows/fe-preview.yml/runs?head_sha=${encodeURIComponent(sha)}&per_page=20`)).workflow_runs ?? []

const branchRuns = async (repo: string, branch: string) =>
  (await githubRest<{ workflow_runs?: PreviewRun[] }>(`/repos/${repo}/actions/workflows/fe-preview.yml/runs?branch=${encodeURIComponent(branch)}&event=pull_request&per_page=20`)).workflow_runs ?? []

// Asked only when the head commit has no preview yet: whether GitHub will build one, and what the preview shows meanwhile.
const prFacts = async (repo: string, number: number, pr: GithubPr, state: PreviewState) => {
  if (state === 'current') return null
  const liveSha = await branchRuns(repo, pr.head.ref).then((runs) => liveShaOf(runs, pr.head.sha), () => null)
  return { number, base: pr.base?.ref ?? 'its base', mergeable: mergeableOf(pr), liveSha }
}

// GitHub lists at most 3000 files, 100 a page: a backend file past the first page still counts.
const prFiles = async (repo: string, number: number): Promise<string[] | null> => {
  const found: string[] = []
  try {
    for (let page = 1; page <= 30; page++) {
      const files = await githubRest<{ filename: string }[]>(`/repos/${repo}/pulls/${number}/files?per_page=100&page=${page}`)
      found.push(...files.map((file) => file.filename))
      if (files.length < 100) break
    }
    return found
  } catch {
    return null
  }
}

// Whether the card is offered needs the PR's own files on every page load: a minute is fresh enough, as for the comment. Kept in memory only.
const ownFiles = new Map<string, { at: number; files: string[] | null }>()
const filesOfPr = async (ref: PrRef, fresh = false) => {
  const key = formatPrRef(ref)
  const kept = ownFiles.get(key)
  if (kept && !fresh && Date.now() - kept.at < COMMENT_KEEP_MS) return kept.files
  const files = await prFiles(repoOf(ref), ref.number)
  ownFiles.set(key, { at: Date.now(), files })
  return files
}

// no-preview: frontend code, but the workflow wrote no comment (yet).
export const kindOf = async (ref: PrRef, fresh: boolean): Promise<'yes' | 'no' | 'no-preview' | null> => {
  const files = await filesOfPr(ref, fresh)
  if (files === null) return null
  if (isBackendChange(files) || !files.some((file) => file.startsWith('packages/'))) return 'no'
  return offersPreviewTest(repoOf(ref), await previewComment(ref, true), files) ? 'yes' : 'no-preview'
}

// A plain GET from the machine Playwright runs on: any answer below 400 counts as up. It sends nothing but the GET.
const REACH_SCRIPT = String.raw`
const out = (value) => process.stdout.write('\n@@RESULT@@' + JSON.stringify(value))
fetch(INPUT.url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(INPUT.timeoutMs) }).then(
  (response) => out(response.status < 400 ? { ok: true } : { ok: false, detail: 'status ' + response.status }),
  (error) => out({ ok: false, detail: String((error && error.message) || error).slice(0, 120) }),
)
`

const reach = async (url: string, host: string): Promise<{ ok: boolean; detail?: string } | null> =>
  runRemoteNode<{ ok: boolean; detail?: string }>(REACH_SCRIPT, { url, timeoutMs: REACH_TIMEOUT_MS }, host, REACH_TIMEOUT_MS + 20_000).catch(() => null)

// Whether the demo Backoffice token file is there, not empty and readable. It is never opened: its contents stay on the machine.
const TOKEN_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const file = path.join(os.homedir(), '.pr-review', 'demo-backoffice-token')
let ok = false
try {
  fs.accessSync(file, fs.constants.R_OK)
  const found = fs.statSync(file)
  ok = found.isFile() && found.size > 0
} catch {}
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ ok }))
`

const hasToken = (host: string): Promise<{ ok: boolean } | null> => runRemoteNode<{ ok: boolean }>(TOKEN_SCRIPT, {}, host, REACH_TIMEOUT_MS + 20_000).catch(() => null)

// Only when it is missing: which other machines that answer have one, to copy it from.
const tokenOn = async (machine: Machine) => {
  const answer = await hasToken(machine.host)
  if (answer?.ok !== false) return tokenCheck(machine, answer, [])
  const others = (await allMachines()).filter((other) => other.id !== machine.id && other.host !== machine.host)
  const holders = (await Promise.all(others.map(async (other) => (!(await isDown(other).catch(() => true)) && (await hasToken(other.host))?.ok ? [other] : [])))).flat()
  return tokenCheck(machine, answer, holders)
}

const asPreviewJob = (job: Job): PreviewJob => ({
  id: job.id,
  kind: job.kind,
  state: job.stopped && job.state !== 'done' ? 'failed' : job.state,
  stopped: job.stopped,
  createdAt: job.createdAt,
  finishedAt: job.finishedAt,
  input: job.input,
  result: job.result,
  answer: job.answer,
  live: job.result ? null : liveCases(jobTexts(job.id)),
})

const jobsOf = async (test: PreviewTest): Promise<PreviewJob[]> => {
  const ids = new Set([...test.runs, ...test.fixes.map((fix) => fix.job)])
  return (await allJobs()).filter((job) => ids.has(job.id)).map(asPreviewJob)
}

export const testedOf = async (tests: Record<string, PreviewTest>) => {
  const jobs = await allJobs()
  return Object.fromEntries(
    Object.entries(tests).map(([key, test]) => {
      const ids = new Set([...test.runs, ...test.fixes.map((fix) => fix.job)])
      return [key, { test, jobs: jobs.filter((job) => ids.has(job.id)).map(asPreviewJob) }]
    }),
  )
}

const videoJobOf = async (test: PreviewTest): Promise<PreviewJob | null> => {
  const job = test.videos?.job ? (await allJobs()).find((candidate) => candidate.id === test.videos?.job) : undefined
  return job ? asPreviewJob(job) : null
}

// A new test makes the videos of the one before it old, and both use the same accounts.
const stopVideos = async (test: PreviewTest): Promise<void> => {
  const job = await videoJobOf(test)
  if (job && (job.state === 'queued' || job.state === 'running')) await stopJob(test.ticket, { id: job.id })
}

// PRs whose machine gets the voice first. In memory: after a restart the videos start again, by themselves or with your click.
const preparing = new Set<string>()

const startVideos = async (test: PreviewTest, by: Job['by']): Promise<void> => {
  if (preparing.has(test.pr)) return
  preparing.add(test.pr)
  try {
    await getVoice((await machineOfProject(test.ticket)).host)
  } finally {
    preparing.delete(test.pr)
  }
  const now = (await read()).tests[test.pr]
  // Meanwhile a new test began.
  if (!now || now.startedAt !== test.startedAt || now.testedSha !== test.testedSha || now.phase !== 'testing' || isWorking(now, await jobsOf(now))) return
  const job = await addJob(test.ticket, videoRequest(test, linesOf(test, await jobsOf(test))), by)
  if (!job) throw new HttpError(409, 'The videos could not start')
  await changeTest(test.pr, (before) => ({ ...before, videos: { job: job.id, sha: test.testedSha } }))
  void pump(test.ticket).catch((error: unknown) => console.error(`[pr-review] the videos of ${test.pr} could not start`, error))
}

const makeVideos = async (ref: PrRef) => {
  const test = await testOf(ref)
  if (test.phase !== 'testing' || isWorking(test, await jobsOf(test))) throw new HttpError(409, 'Wait until the test has finished')
  const pr = await githubRest<GithubPr>(`/repos/${test.repo}/pulls/${test.number}`)
  if (pr.state !== 'open' || pr.merged) throw new HttpError(409, 'Only an open PR has a preview to record')
  if (pr.head.sha !== test.testedSha) throw new HttpError(409, 'The PR has a new commit since this test: Test again first')
  void startVideos(test, 'you').catch((error: unknown) => console.error(`[pr-review] the videos of ${test.pr} could not start`, error))
  return viewOf(ref)
}

const startRun = async (test: PreviewTest, sha: string, request = runRequest(test, sha), by: Job['by'] = test.auto ? 'app' : 'you'): Promise<void> => {
  await stopVideos(test)
  const job = await addJob(test.ticket, request, by, test.auto ? 'preview-test' : undefined)
  if (!job) throw new HttpError(409, 'The preview test could not start')
  await changeTest(test.pr, (before) => ({ ...before, phase: 'testing', testedSha: request.input.sha ?? sha, runs: before.runs.includes(job.id) ? before.runs : [...before.runs, job.id], waitingSince: null, retest: null }))
  if (test.auto && !request.input.only) await noteRun({ project: test.ticket, action: 'preview-test', key: `preview-test:${test.pr}:${sha}`, run: `job:${job.id}`, text: `Autopilot started: Test #${test.number} on its preview`, subject: `#${test.number}` })
  void pump(test.ticket).catch((error: unknown) => console.error(`[pr-review] the preview dev test of ${test.pr} could not start`, error))
}

const projectOf = async (repo: string, number: number) => {
  const hub = await loadHub(false)
  const project = hub.projects.find((candidate) => candidate.prs.some((pr) => pr.repo.toLowerCase() === repo.toLowerCase() && pr.number === number)) ?? null
  return { hub, project }
}

const asSibling = (pr: HubPr) => ({ repo: pr.repo, number: pr.number, title: pr.title, state: pr.state, tickets: pr.tickets, parent: pr.parent })

const starting = new Set<string>()

// The checks run first; each one that fails stops it and says which. Test anyway (always your click) lets only the backend check through.
export const startTest = async (ref: PrRef, how: { anyway?: boolean; by?: 'you' | 'app' } = {}) => {
  const key = formatPrRef(ref)
  // Your click and the app's own look can come in the same second.
  if (starting.has(key)) throw new HttpError(409, 'Its preview test is starting already')
  starting.add(key)
  try {
    return await checkAndStart(ref, how)
  } finally {
    starting.delete(key)
  }
}

const checkAndStart = async (ref: PrRef, { anyway = false, by = 'you' }: { anyway?: boolean; by?: 'you' | 'app' }) => {
  const repo = repoOf(ref)
  const key = formatPrRef(ref)
  const [pr, comment, { hub, project }, stored, changed] = await Promise.all([githubRest<GithubPr>(`/repos/${repo}/pulls/${ref.number}`), previewComment(ref, true), projectOf(repo, ref.number), read(), filesOfPr(ref, true)])
  if (!offersPreviewTest(repo, comment, changed) || !comment) throw new HttpError(409, 'Only a frontend PR without backend code of its own is tested on its preview')
  if (pr.state !== 'open' || pr.merged) throw new HttpError(409, 'Only an open PR is tested on its preview')
  const before = stored.tests[key]
  if (before && isWorking(before, await jobsOf(before))) throw new HttpError(409, 'Its preview test is still working')
  if (before) await stopVideos(before)
  const titleTicket = TICKET.exec(pr.title)?.[0] ?? ''
  const ticket = project?.ticket ?? titleTicket
  if (!ticket) throw new HttpError(409, 'The PR names no ticket, so the app does not know its project')
  const self = project?.prs.find((candidate) => candidate.repo.toLowerCase() === repo.toLowerCase() && candidate.number === ref.number)
  const now = new Date().toISOString()
  const test: PreviewTest = {
    pr: key,
    repo,
    number: ref.number,
    ticket,
    prTicket: titleTicket || ticket,
    title: pr.title,
    url: comment.url,
    branch: pr.head.ref,
    mine: !hub.viewer || hub.viewer === pr.user?.login,
    machine: '',
    phase: 'checking',
    checks: [],
    waitingSince: now,
    testedSha: pr.head.sha,
    runs: [],
    added: before?.added ?? [],
    removed: before?.removed ?? [],
    notBug: [],
    fixes: [],
    startedAt: now,
    conflictFix: before?.conflictFix ?? null,
    autoRuns: by === 'app' ? autoRunsWith(before, Date.now()) : (before?.autoRuns ?? []),
    ...(by === 'app' ? { auto: true as const } : {}),
  }
  const machine = await machineOfProject(ticket)
  test.machine = machine.name
  await change((next) => ({ ...next, tests: { ...next.tests, [key]: test } }))
  // The hub may be minutes old: an open sibling is asked again, so a backend PR merged just now counts.
  const known = siblingsToCheck({ repo, number: ref.number, tickets: self?.tickets.length ? self.tickets : [ticket] }, (project?.prs ?? []).map(asSibling))
  const siblings = (await Promise.all(known.map(async (sibling) => {
    const now = await githubRest<GithubPr>(`/repos/${repo}/pulls/${sibling.number}`).catch(() => null)
    return now && (now.merged || now.state !== 'open') ? [] : [sibling]
  }))).flat()
  const files = Object.fromEntries(await Promise.all(siblings.map(async (sibling) => [sibling.number, await prFiles(repo, sibling.number)] as const)))
  const [found, reached, token, runs] = await Promise.all([backendCheck(siblings, files), reach(comment.url, machine.host), tokenOn(machine), previewRuns(repo, pr.head.sha)])
  const backend = anyway ? skipBackendCheck(found) : found
  const state = previewStateOf(runs, pr.head.sha)
  const decided = previewDecision(state, pr.head.sha, now, Date.now(), await prFacts(repo, ref.number, pr, state))
  const checks: Check[] = [backend, decided.check, reachCheck(machine.name, reached), token]
  const blocked = checksBlock(checks, decided.do)
  await changeTest(key, (current) => ({ ...current, checks, phase: blocked ? 'blocked' : decided.do === 'wait' ? 'waiting' : current.phase }))
  if (!blocked && decided.do === 'start') await startRun({ ...test, checks }, pr.head.sha)
  return viewOf(ref)
}

const testOf = async (ref: PrRef): Promise<PreviewTest> => {
  const test = (await read()).tests[formatPrRef(ref)]
  if (!test) throw new HttpError(404, 'This PR has no preview test')
  return test
}

const lineOf = async (test: PreviewTest, id: string): Promise<Line> => {
  const line = linesOf(test, await jobsOf(test)).find((candidate) => candidate.id === id)
  if (!line) throw new HttpError(404, 'This line does not exist any more. Reload the page.')
  return line
}

const LINE_ID = /^[A-Za-z0-9_-]{1,20}$/

// Remove, restore, add or mark a line. It changes what the next run tests; a run that works already goes on as it was told.
const editLine = async (ref: PrRef, body: Record<string, unknown>) => {
  const test = await testOf(ref)
  const act = String(body.act ?? '')
  const id = typeof body.id === 'string' && LINE_ID.test(body.id) ? body.id : ''
  if (act === 'add') {
    const title = typeof body.text === 'string' ? body.text.trim().replace(/\s+/g, ' ').slice(0, 200) : ''
    if (!title) throw new HttpError(400, 'Say what to test')
    await changeTest(test.pr, (before) => ({ ...before, added: [...before.added, { id: nextAddedId(before), title }] }))
  } else if (!id) throw new HttpError(400, 'No line given')
  else if (act === 'remove') await changeTest(test.pr, (before) => ({ ...before, removed: [...new Set([...before.removed, id])], added: before.added.filter((added) => added.id !== id) }))
  else if (act === 'restore') await changeTest(test.pr, (before) => ({ ...before, removed: before.removed.filter((removed) => removed !== id) }))
  else if (act === 'not-a-bug') {
    if (!canMarkNotBug(await lineOf(test, id))) throw new HttpError(409, 'Only a bug or a setup problem can be marked Not a bug')
    await changeTest(test.pr, (before) => ({ ...before, notBug: [...new Set([...before.notBug, id])] }))
  } else if (act === 'bug-again') await changeTest(test.pr, (before) => ({ ...before, notBug: before.notBug.filter((marked) => marked !== id) }))
  else throw new HttpError(400, 'Unknown change')
  return viewOf(ref)
}

// Your click, per bug, only on your own PR: one commit on its branch.
const fixLine = async (ref: PrRef, body: Record<string, unknown>) => {
  const test = await testOf(ref)
  if (!test.mine) throw new HttpError(403, 'Only your own PR is fixed from here; add the bug to your review instead')
  const jobs = await jobsOf(test)
  const busy = jobs.some((job) => test.runs.includes(job.id) && (job.state === 'queued' || job.state === 'running'))
  if (busy) throw new HttpError(409, 'Wait until Claude is done before a fix goes to the branch')
  const line = await lineOf(test, typeof body.id === 'string' ? body.id : '')
  if (line.state !== 'red') throw new HttpError(409, 'Only a red line is fixed')
  const machine = await machineOfProject(test.ticket)
  const tool = await syncTool('push-pr-branch.cjs', await readFile(PUSH_TOOL, 'utf8'), machine.host)
  const context = line.bug && line.jobId ? bugContext(line.bug, line.jobId) : `${line.title}: ${line.note}`
  const job = await addJob(test.ticket, fixRequest({ test, line, context, pushTool: tool.path }), 'you')
  if (!job) throw new HttpError(409, 'The fix could not be queued')
  await changeTest(test.pr, (before) => ({ ...before, fixes: [...before.fixes, { case: line.id, job: job.id, at: new Date().toISOString() }] }))
  void pump(test.ticket).catch((error: unknown) => console.error(`[pr-review] the fix of ${test.pr} could not start`, error))
  return viewOf(ref)
}

// Your click on a setup problem, once you fixed what was missing: that line alone runs again.
const retestLine = async (ref: PrRef, body: Record<string, unknown>) => {
  const test = await testOf(ref)
  if (test.phase !== 'testing') throw new HttpError(409, 'Test again instead')
  const pr = await githubRest<GithubPr>(`/repos/${test.repo}/pulls/${test.number}`)
  if (pr.state !== 'open' || pr.merged) throw new HttpError(409, 'Only an open PR is tested on its preview')
  const id = typeof body.id === 'string' && LINE_ID.test(body.id) ? body.id : ''
  const request = lineRetestRequest(test, await jobsOf(test), id, pr.head.sha)
  if (typeof request === 'string') throw new HttpError(409, request)
  await startRun(test, pr.head.sha, request, 'you')
  return viewOf(ref)
}

const conflictRunning = (fix: ConflictFix | null | undefined): boolean => {
  const run = fix?.state === 'running' ? currentRun(fix.run) : null
  return run?.id === fix?.id && run?.status === 'running'
}

interface ConflictFollowUp {
  type: 'preview-conflicts'
  pr: string
}

export const isPreviewConflictFollowUp = (value: unknown): value is ConflictFollowUp =>
  typeof value === 'object' && value !== null && (value as Partial<ConflictFollowUp>).type === 'preview-conflicts' && typeof (value as Partial<ConflictFollowUp>).pr === 'string'

// When it pushed, the 30 s check sees the new head commit and the usual wait for its preview takes over.
export const afterConflictFix =
  ({ pr }: ConflictFollowUp): OnFinish =>
  (status, result, run) => {
    const outcome = conflictFixOutcome(status === 'done' ? parseFixAnswer(result) : null, result)
    void changeTest(pr, (before) => (before.conflictFix?.id === run.id ? { ...before, conflictFix: { ...before.conflictFix, state: outcome.state, note: outcome.note.slice(0, 400) } } : before)).catch((error: unknown) =>
      console.error(`[pr-review] the conflict fix of ${pr} could not be kept`, error),
    )
  }

// Your click, on your own PR blocked by merge conflicts: the merge queue's conflict fix brings the base branch in and pushes, never by force.
const fixConflicts = async (ref: PrRef) => {
  const test = await testOf(ref)
  if (!test.mine) throw new HttpError(403, 'Only your own PR gets its conflicts fixed from here')
  const shown = conflictFixShown(test, conflictRunning(test.conflictFix))
  if (shown?.show === 'running') throw new HttpError(409, 'Claude is already resolving the conflicts')
  if (!shown) throw new HttpError(409, 'It has no merge conflicts now: Check again')
  const followUp: ConflictFollowUp = { type: 'preview-conflicts', pr: test.pr }
  const started = await fixConflictsFor(ref, afterConflictFix(followUp), followUp)
  await changeTest(test.pr, (before) => ({ ...before, conflictFix: { run: started.run, id: started.id, state: 'running', note: '', at: new Date().toISOString() } }))
  return viewOf(ref)
}

const stopTest = async (ref: PrRef) => {
  const test = await testOf(ref)
  await changeTest(test.pr, (before) => ({ ...before, phase: 'stopped' }))
  for (const job of await jobsOf(test)) if (job.state === 'queued' || job.state === 'running') await stopJob(test.ticket, { id: job.id })
  return viewOf(ref)
}

// Given by server/autoPreview.ts: importing it here would close a circle.
let soonOf: (ref: PrRef) => Promise<string | null> = async () => null
export const tellSoonWith = (given: typeof soonOf): void => void (soonOf = given)

export const viewOf = async (ref: PrRef) => {
  const key = formatPrRef(ref)
  const [stored, comment, files] = await Promise.all([read(), previewComment(ref).catch(() => null), filesOfPr(ref)])
  const test = stored.tests[key] ?? null
  const base = { offered: offersPreviewTest(repoOf(ref), comment, files), url: comment?.url ?? null }
  if (!test) return { ...base, soon: base.offered ? await soonOf(ref).catch(() => null) : null, test: null, lines: [], removed: [], working: false, mergeEnabled: false, score: '', runs: [], conflictFix: null, videos: null, progress: null }
  const jobs = await jobsOf(test)
  const finished = jobs.filter((job) => test.runs.includes(job.id) && job.state === 'done')
  const found = Object.fromEntries(await Promise.all(finished.map(async (job) => [job.id, await mediaFilesOf(job.id)] as const)))
  const lines = withFoundMedia(linesOf(test, jobs), found)
  const every = linesOf({ ...test, removed: [] }, jobs)
  const resolving = conflictRunning(test.conflictFix)
  const working = isWorking(test, jobs) || test.phase === 'checking' || (test.phase === 'waiting' && !blockedByConflict(test)) || resolving
  const video = await videoJobOf(test)
  const videos: VideosShown | null = preparing.has(test.pr) ? { state: 'making', job: '' } : videosShown(test, video, video?.state === 'done' ? await mediaFilesOf(video.id) : [], working)
  const runs = test.runs.flatMap((id) => jobs.filter((job) => job.id === id)).map((job) => ({ id: job.id, state: job.state, sha: job.input.sha ?? '', retest: Boolean(job.input.only), runUrl: typeof job.result?.runUrl === 'string' ? job.result.runUrl : '', failure: job.state === 'failed' ? (job.answer ?? '').split('\n')[0].slice(0, 200) : '' }))
  const conflictFix = conflictFixShown(test, resolving)
  return { ...base, soon: null, test, lines, removed: every.filter((line) => test.removed.includes(line.id)).map((line) => ({ id: line.id, title: line.title })), working, mergeEnabled: test.phase === 'testing' && mergeEnabled(lines, working), score: scoreOf(lines), runs, conflictFix, videos, progress: test.phase === 'testing' ? fixProgressOf(test, lines, conflictFix) : null }
}

// Every 30 s: a test waiting for its preview starts once the preview runs the head commit; after a pushed fix the retest starts by itself.
const tick = async () => {
  const { tests } = await read()
  for (const test of Object.values(tests)) {
    if (test.phase !== 'waiting' && test.phase !== 'testing') continue
    try {
      if (test.phase === 'testing') {
        const jobs = await jobsOf(test)
        if (videosStartNow(test, jobs, linesOf(test, jobs), Date.now()) && !preparing.has(test.pr) && !(await isPaused())) {
          const open = await githubRest<GithubPr>(`/repos/${test.repo}/pulls/${test.number}`)
          if (open.state === 'open' && !open.merged && open.head.sha === test.testedSha) void startVideos(test, 'app').catch((error: unknown) => console.error(`[pr-review] the videos of ${test.pr} could not start`, error))
          else await changeTest(test.pr, (before) => ({ ...before, videos: { job: '', sha: test.testedSha } }))
          continue
        }
        if (!linesOf(test, jobs).some((line) => line.fix?.stage === 'pushed') || isWorking(test, jobs)) continue
      }
      const pr = await githubRest<GithubPr>(`/repos/${test.repo}/pulls/${test.number}`)
      if (pr.state !== 'open' || pr.merged) continue
      const state = previewStateOf(await previewRuns(test.repo, pr.head.sha), pr.head.sha)
      if (test.phase === 'testing') {
        const retest = retestRequest(test, await jobsOf(test), { state, headSha: pr.head.sha })
        if (retest) await startRun(test, pr.head.sha, retest, 'app')
        else if (state !== 'current') {
          const wait = retestWaitAfter(test.retest, { state, sha: pr.head.sha, pr: await prFacts(test.repo, test.number, pr, state) }, Date.now())
          if (JSON.stringify(wait) !== JSON.stringify(test.retest)) await changeTest(test.pr, (before) => ({ ...before, retest: wait }))
        }
        continue
      }
      const decided = previewDecision(state, pr.head.sha, test.waitingSince, Date.now(), await prFacts(test.repo, test.number, pr, state))
      const checks = test.checks.map((check) => (check.name === 'preview' ? decided.check : check))
      if (decided.do === 'wait') {
        const waitingSince = waitingSinceAfter(test.checks, decided.check, test.waitingSince, Date.now())
        if (JSON.stringify(checks) !== JSON.stringify(test.checks) || waitingSince !== test.waitingSince) await changeTest(test.pr, (before) => ({ ...before, checks, waitingSince }))
        continue
      }
      // One at a time, and nothing new while Autopilot is paused: it waits for its turn, and is looked at again in 30 seconds.
      if (test.auto && decided.do === 'start' && ((await isPaused()) || isTesting(await testedOf((await read()).tests), Date.now(), test.pr))) continue
      await changeTest(test.pr, (before) => ({ ...before, checks, phase: decided.do === 'block' ? 'blocked' : before.phase }))
      if (decided.do === 'start') await startRun({ ...test, checks }, pr.head.sha)
    } catch (error) {
      console.error(`[pr-review] the preview dev test of ${test.pr} could not be checked`, error)
    }
  }
}

registerTimer({ name: 'preview-tests', label: 'Preview tests', everyMs: PREVIEW_POLL_MS, safety: 'outward', run: tick })

export const previewTestRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>, refOf: (url: URL) => PrRef): Promise<unknown> => {
  if (url.pathname === '/preview-test' && method === 'GET') return viewOf(refOf(url))
  if (method !== 'POST') throw new HttpError(404, 'Not found')
  const ref = refOf(url)
  const given = await body()
  if (url.pathname === '/preview-test/start') return startTest(ref)
  if (url.pathname === '/preview-test/anyway') return startTest(ref, { anyway: true })
  if (url.pathname === '/preview-test/line') return editLine(ref, given)
  if (url.pathname === '/preview-test/fix') return fixLine(ref, given)
  if (url.pathname === '/preview-test/retest-line') return retestLine(ref, given)
  if (url.pathname === '/preview-test/videos') return makeVideos(ref)
  if (url.pathname === '/preview-test/stop-videos') {
    await stopVideos(await testOf(ref))
    return viewOf(ref)
  }
  if (url.pathname === '/preview-test/stop') return stopTest(ref)
  if (url.pathname === '/preview-test/fix-conflicts') return fixConflicts(ref)
  throw new HttpError(404, 'Not found')
}
