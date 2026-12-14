import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { isPaused, limitToday, noteRun } from './autopilot.ts'
import { projectSwitch } from './automation.ts'
import { CLAUDE_MODEL, currentRun, type OnFinish, REMOTE_PATH, startRun, stopRun } from './claude.ts'
import { events } from './events.ts'
import { loadHub } from './hub.ts'
import { hostOfPr } from './machines.ts'
import { loadPrChecks } from './prChecks.ts'
import { prKeyOf } from './reviewSteps.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { registerTimer } from './timers.ts'
import { bump, somebodyLooks } from './topics.ts'
import { createWorktree, listTargets, worktreeState } from './vm.ts'
import { endOf } from '../src/factory/prOver.ts'
import type { PreReviewFact } from '../src/factory/inboxTypes.ts'
import { afterPreReview, checksOf, failed, fixFindingsPrompt, gateFacts, nextPreReview, oldPr, otherModel, parsePreReview, type PreReview, type PreReviewPr, preReviewPrompt, startEntry } from '../src/factory/review/preReview.ts'
import type { HubPr, HubProject } from '../src/hub/hub.ts'
import type { PrRef } from '../src/lib/prRef.ts'
import { prTopic } from '../src/lib/topics.ts'
import type { ReviewState } from '../src/review/types.ts'

const FILE = path.join(DATA_DIR, 'pre-review.json')
const EVERY_MS = 60_000
const EVERY_MS_ALONE = 5 * 60_000
const FIRST_WAIT_S = 30 * 60
// Without a fresh look nobody knows whether a PR still has to wait, so none is held back.
const HOLDS_FOR_MS = 15 * 60_000
const KEEP_MS = 14 * 24 * 60 * 60_000

interface Store {
  at: string | null
  /** The projects whose PRs wait for their pre-review: those with Autopilot on at the last look. */
  projects: string[]
  prs: Record<string, PreReview>
}

const read = async (): Promise<Store> => {
  const stored = (await readJson(FILE)) as Partial<Store> | null
  return { at: stored?.at ?? null, projects: stored?.projects ?? [], prs: stored?.prs ?? {} }
}
let writing: Promise<unknown> = Promise.resolve()
const change = (apply: (store: Store) => Store): Promise<Store> => {
  const next = writing.then(async () => {
    const before = await read()
    const after = apply(before)
    if (after !== before) await writeJson(FILE, after)
    return after
  })
  writing = next.catch(() => undefined)
  return next
}
const changeEntry = (key: string, apply: (entry: PreReview) => PreReview) => change((store) => (store.prs[key] ? { ...store, prs: { ...store.prs, [key]: apply(store.prs[key]) } } : store))

const now = () => new Date().toISOString()
const runKey = (key: string) => `pre-review:${key}`
const refOfPr = (pr: Pick<HubPr, 'repo' | 'number'>): PrRef => ({ owner: pr.repo.split('/')[0], repo: pr.repo.split('/')[1], number: pr.number })
const readReview = async (ref: PrRef) => (await readJson(path.join(DATA_DIR, `${ref.owner}__${ref.repo}__${ref.number}.review.json`))) as Partial<ReviewState> | null
const tell = (ref: PrRef) => bump(prTopic({ repo: `${ref.owner}/${ref.repo}`, number: ref.number }))

const worktreeFor = async (ref: PrRef, branch: string): Promise<string> => {
  const repo = `${ref.owner}/${ref.repo}`
  const host = hostOfPr(ref)
  const known = (await listTargets(repo, branch, host)).worktrees[0]?.path
  const created = known ? null : await createWorktree(repo, branch, ref.number, host)
  const tree = known ?? created?.path
  if (!tree || !REMOTE_PATH.test(tree) || tree.includes('..')) throw new Error(created?.error ?? `no checkout of ${branch} was found or made`)
  return tree
}

interface FollowUp {
  type: 'pre-review' | 'pre-review-fix'
  ref: PrRef
  sha: string
  pr: PreReviewPr
}

export const isPreReviewFollowUp = (value: unknown): value is FollowUp => {
  const given = value as Partial<FollowUp> | null
  return typeof given === 'object' && given !== null && (given.type === 'pre-review' || given.type === 'pre-review-fix') && typeof given.sha === 'string' && typeof given.ref?.number === 'number' && typeof given.ref.owner === 'string' && typeof given.ref.repo === 'string' && typeof given.pr?.headRef === 'string'
}

// Only the PR's own session may change its branch, and only while nobody works there.
const buildSession = async (ref: PrRef): Promise<{ cwd: string; sessionId: string } | null> => {
  const target = (await readReview(ref))?.target
  if (!target || currentRun(prKeyOf(ref))?.status === 'running') return null
  const { busy } = await worktreeState(target.worktree, hostOfPr(ref)).catch(() => ({ busy: true }))
  return busy ? null : { cwd: target.cwd, sessionId: target.sessionId }
}

const startFix = (followUp: FollowUp, entry: PreReview, session: { cwd: string; sessionId: string }) => {
  const { ref, pr } = followUp
  const next: FollowUp = { ...followUp, type: 'pre-review-fix' }
  startRun(prKeyOf(ref), { kind: 'pre-review-fix', prompt: fixFindingsPrompt(pr, entry.findings), path: session.cwd, sessionId: session.sessionId, resume: true, host: hostOfPr(ref) }, afterPreReviewRun(next), next)
  void noteRun({ project: entry.project, action: 'watch', key: prKeyOf(ref), run: prKeyOf(ref), text: `Claude fixes what the pre-review of #${ref.number} found` })
}

const isOver = async (ref: PrRef): Promise<boolean> => {
  const key = prKeyOf(ref)
  const { projects } = await loadHub(false)
  return projects.some((project) => project.prs.some((pr) => prKeyOf(refOfPr(pr)) === key && endOf(pr.state) !== null))
}

const finishRead = async (followUp: FollowUp, status: 'done' | 'error', result: string): Promise<void> => {
  const { ref, sha } = followUp
  const key = prKeyOf(ref)
  const entry = (await read()).prs[key]
  // A push or your own start of the review made this answer old.
  if (!entry || entry.sha !== sha || entry.state !== 'running') return
  const outcome = status === 'done' ? parsePreReview(result) : { error: result.split('\n')[0].slice(0, 200) }
  const hasStarted = ((await readReview(ref))?.cycles ?? []).length > 0
  const session = 'findings' in outcome && outcome.findings.length > 0 && !hasStarted && !entry.asked && !(await isOver(ref)) ? await buildSession(ref) : null
  const after = afterPreReview(entry, outcome, session !== null, now())
  await changeEntry(key, () => after.entry)
  if (after.fix && session) startFix(followUp, after.entry, session)
  if ('findings' in outcome) events.note({ type: 'pre-review.done', by: 'app', pr: key, ticket: entry.project, text: `Pre-review of #${ref.number}: ${outcome.findings.length === 0 ? 'nothing found' : `${outcome.findings.length} found${after.fix ? ', Claude works on it' : ''}`}`, data: { found: outcome.findings.length, model: entry.model ?? null } })
  tell(ref)
}

const finishFix = async ({ ref }: FollowUp, status: 'done' | 'error'): Promise<void> => {
  const key = prKeyOf(ref)
  if (status === 'error') await changeEntry(key, (entry) => (entry.state === 'fixing' ? { ...entry, state: 'passed', note: `Claude could not work on what the pre-review found`, finishedAt: now() } : entry))
  tell(ref)
  await tick()
}

export const afterPreReviewRun =
  (followUp: FollowUp): OnFinish =>
  (status, result) =>
    void (followUp.type === 'pre-review' ? finishRead(followUp, status, result) : finishFix(followUp, status)).catch((error: unknown) => console.error(`[pr-review] pre-review of ${prKeyOf(followUp.ref)}`, error))

const start = async (pr: Pick<HubPr, 'repo' | 'number' | 'title' | 'baseRef' | 'headRef' | 'headSha'>, project: string): Promise<void> => {
  const ref = refOfPr(pr)
  const key = prKeyOf(ref)
  try {
    const worktree = await worktreeFor(ref, pr.headRef)
    const about: PreReviewPr = { repo: pr.repo, number: pr.number, title: pr.title, baseRef: pr.baseRef, headRef: pr.headRef, headSha: pr.headSha, worktree }
    const followUp: FollowUp = { type: 'pre-review', ref, sha: pr.headSha, pr: about }
    const model = otherModel(CLAUDE_MODEL, process.env.PR_REVIEW_PRE_REVIEW_MODEL)
    await changeEntry(key, (entry) => ({ ...entry, model, runKey: runKey(key) }))
    startRun(runKey(key), { kind: 'pre-review', prompt: preReviewPrompt(about), path: worktree, sessionId: randomUUID(), resume: false, host: hostOfPr(ref), model }, afterPreReviewRun(followUp), followUp)
    await noteRun({ project, action: 'watch', key, run: runKey(key), text: `Pre-review of #${pr.number} in a fresh session` })
  } catch (error) {
    await changeEntry(key, (entry) => failed(entry, error instanceof Error ? error.message : String(error)))
  }
  tell(ref)
}

const stoppedBy = async (): Promise<string | null> => {
  if (await isPaused()) return 'Autopilot is paused'
  const reached = await limitToday()
  return reached === 'cap' ? 'the daily cap of Autopilot runs is reached' : reached === 'budget' ? 'the Autopilot budget of today is used up' : null
}

const pass = async (): Promise<void> => {
  const hub = await loadHub(false)
  const switches = await Promise.all(hub.projects.map(async (project) => [project, await projectSwitch(project.ticket)] as const))
  const found = new Map<string, { pr: HubPr; project: string }>()
  const ready = new Set(hub.projects.flatMap((project) => project.prs.filter((pr) => pr.status === 'ready').map((pr) => prKeyOf(refOfPr(pr)))))
  for (const [project, on] of switches) if (on) for (const pr of project.prs) if (pr.status === 'ready' && pr.state === 'open' && pr.author === hub.viewer) found.set(prKeyOf(refOfPr(pr)), { pr, project: project.ticket })
  const stopped = found.size > 0 ? await stoppedBy() : null
  const { at: lastAt, prs: before } = await read()
  const unknown = hub.projects.some((project) => project.error)
  if (lastAt === null) {
    // A project that could not be read now would look new the next time.
    if (unknown && process.uptime() < FIRST_WAIT_S) return
    await change((store) => ({ ...store, prs: { ...Object.fromEntries([...found].map(([key, { pr, project }]) => [key, oldPr(pr.headSha, project, now())])), ...store.prs } }))
  }
  const isBusy = (entry: PreReview) => entry.state === 'fixing' || entry.state === 'running'
  const isRecent = (entry: PreReview) => Date.now() - Date.parse(entry.finishedAt ?? entry.seenAt) < KEEP_MS
  const kept = new Set(Object.entries(before).flatMap(([key, entry]) => (found.has(key) || isBusy(entry) || unknown || (isRecent(entry) && entry.finishedAt !== null && (ready.has(key) || entry.findings.length > 0)) ? [key] : [])))
  for (const [key, { pr, project }] of found) {
    const ref = refOfPr(pr)
    const { prs } = await read()
    const settled = prs[key]?.sha === pr.headSha && (prs[key].state === 'passed' || prs[key].state === 'skipped')
    // Nothing waits for these checks any more: they are only shown.
    if (settled && !somebodyLooks()) continue
    const { checks } = await loadPrChecks(ref)
    const running = Object.keys(prs).filter((other) => currentRun(runKey(other))?.status === 'running').length
    const isRunning = currentRun(prs[key]?.state === 'fixing' ? key : runKey(key))?.status === 'running'
    const step = nextPreReview(prs[key] ?? null, { headSha: pr.headSha, project, checks: checksOf(checks), now: now(), stopped, running, isRunning })
    if (JSON.stringify(step.entry) !== JSON.stringify(prs[key])) {
      await change((store) => ({ ...store, prs: { ...store.prs, [key]: step.entry } }))
      tell(ref)
    }
    if (step.start) await start(pr, project)
  }
  await change((store) => ({ at: now(), projects: switches.flatMap(([project, on]) => (on ? [project.ticket] : [])), prs: Object.fromEntries(Object.entries(store.prs).filter(([key, entry]) => found.has(key) || kept.has(key) || isBusy(entry) || !before[key])) }))
}

let ticking: Promise<void> | null = null
const tick = (): Promise<void> => (ticking ??= pass().finally(() => (ticking = null)))
let lookedAt = 0
const look = (): Promise<void> | undefined => {
  if (!somebodyLooks() && Date.now() - lookedAt < EVERY_MS_ALONE - 1000) return undefined
  lookedAt = Date.now()
  return tick()
}
registerTimer({ name: 'pre-review', label: 'Pre-reviews', everyMs: EVERY_MS, safety: 'outward', run: look })

export const preReviewFacts = async (projects: readonly HubProject[], viewer: string): Promise<Record<string, PreReviewFact>> => {
  const { at, prs, projects: waiting } = await read()
  return gateFacts({ prs, waiting: at !== null && Date.now() - Date.parse(at) < HOLDS_FOR_MS ? waiting : [], projects, viewer })
}

export type PreReviewView = Pick<PreReview, 'state' | 'note' | 'findings' | 'checks' | 'finishedAt' | 'sha' | 'model'>

const viewOf = async (ref: PrRef): Promise<{ preReview: PreReviewView | null }> => {
  const entry = (await read()).prs[prKeyOf(ref)]
  return { preReview: entry ? { state: entry.state, note: entry.note, findings: entry.findings, checks: entry.checks, finishedAt: entry.finishedAt, sha: entry.sha, model: entry.model } : null }
}

// Your own click: no cap, no switch, and the findings come to you instead of the build session.
const runNow = async (ref: PrRef) => {
  const key = prKeyOf(ref)
  if (currentRun(runKey(key))?.status === 'running') throw new HttpError(409, 'A pre-review of this PR runs already')
  const hub = await loadHub(false)
  const project = hub.projects.find((candidate) => candidate.prs.some((pr) => prKeyOf(refOfPr(pr)) === key))
  const pr = project?.prs.find((candidate) => prKeyOf(refOfPr(candidate)) === key)
  if (!pr || !project) throw new HttpError(404, 'This PR is in none of your projects')
  if (endOf(pr.state)) throw new HttpError(409, `This PR is ${pr.state}, so there is nothing to pre-review`)
  await change((store) => ({ ...store, prs: { ...store.prs, [key]: { ...startEntry(pr.headSha, project.ticket, now(), store.prs[key] ?? null), checks: 'none', state: 'running', startedAt: now(), asked: true } } }))
  await start(pr, project.ticket)
  return viewOf(ref)
}

export const preReviewRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>, refOf: (url: URL) => PrRef): Promise<unknown> => {
  if (url.pathname === '/pre-review' && method === 'GET') return viewOf(refOf(url))
  if (url.pathname === '/pre-review/run' && method === 'POST') {
    await body()
    return runNow(refOf(url))
  }
  if (url.pathname === '/pre-review/stop' && method === 'POST') {
    await body()
    const ref = refOf(url)
    stopRun(runKey(prKeyOf(ref)))
    await changeEntry(prKeyOf(ref), (entry) => ({ ...entry, state: 'skipped', note: 'No pre-review: you stopped it', finishedAt: now() }))
    tell(ref)
    return viewOf(ref)
  }
  throw new HttpError(404, 'Unknown pre-review route')
}
