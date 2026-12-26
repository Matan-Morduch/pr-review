import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { parseResolution, parseUpdate, resolvePrompt, type StoppedUpdate, type StoppedUpdates, stillStopped, updateKey, withoutUpdate, withResolutionStep, withUpdate } from '../src/factory/stackUpdate.ts'
import { type HubPr } from '../src/hub/hub.ts'
import { parsePatch } from '../src/lib/diff.ts'
import { formatPrRef, parsePrRef, type PrRef } from '../src/lib/prRef.ts'
import { emptyReview, type ReviewState } from '../src/review/types.ts'
import { currentRun, type OnFinish, type RunView, startRun } from './claude.ts'
import { events } from './events.ts'
import { loadHub, shownHub } from './hub.ts'
import { hostOfPr, pinPrMachine } from './machines.ts'
import { serialized } from './serialized.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { createWorktree, listTargets } from './vm.ts'

const FILE = path.join(DATA_DIR, 'updates-stopped.json')
const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'

const read = async (): Promise<StoppedUpdates> => ((await readJson(FILE)) as StoppedUpdates | null) ?? {}
const change = (apply: (before: StoppedUpdates) => StoppedUpdates): Promise<void> =>
  serialized(FILE, async () => {
    const before = await read()
    const after = apply(before)
    if (JSON.stringify(after) !== JSON.stringify(before)) await writeJson(FILE, after)
  })

const openPrs = async (readHub = () => loadHub(false)): Promise<HubPr[]> => (await readHub().catch(() => ({ projects: [] }))).projects.flatMap((project) => project.prs)

export const stoppedUpdates = async (): Promise<StoppedUpdate[]> => {
  const stored = await read()
  return Object.keys(stored).length === 0 ? [] : stillStopped(stored, await openPrs(shownHub))
}

const reviewFile = (ref: PrRef) => path.join(DATA_DIR, `${ref.owner}__${ref.repo}__${ref.number}.review.json`)
const repoOf = (ref: PrRef) => `${ref.owner}/${ref.repo}`
const keyOf = (ref: PrRef) => formatPrRef(ref).toLowerCase()

/* ---------- after the runs ---------- */

interface UpdateFollowUp {
  type: 'stack-update' | 'stack-resolve'
  ref: PrRef
}

export const updateFollowUp = (ref: PrRef): UpdateFollowUp => ({ type: 'stack-update', ref })

export const isUpdateFollowUp = (value: unknown): value is UpdateFollowUp => {
  const followUp = value as Partial<UpdateFollowUp> | null
  return typeof followUp === 'object' && followUp !== null && (followUp.type === 'stack-update' || followUp.type === 'stack-resolve') && typeof followUp.ref === 'object' && followUp.ref !== null && typeof followUp.ref.number === 'number'
}

interface LoadedPr {
  headSha: string
  files: { path: string; patch: string | null }[]
  viewed: Record<string, string[]>
}
let loadPr: (ref: PrRef) => Promise<LoadedPr> = () => Promise.reject(new Error('not ready'))
export const readPrWith = (load: typeof loadPr): void => {
  loadPr = load
}

const updated = async (ref: PrRef, answer: string, run: RunView): Promise<void> => {
  const results = parseUpdate(answer)
  await change((before) => withUpdate(before, repoOf(ref), results, run.finishedAt ?? new Date().toISOString()))
  for (const result of results.filter((entry) => entry.status === 'conflict')) events.note({ type: 'update.stopped', by: 'app', pr: updateKey(repoOf(ref), result.pr), where: 'app', text: `Updating #${result.pr} stopped on a conflict. Nothing was pushed` })
  const moved = results.filter((entry) => entry.status === 'restacked').map((entry) => `#${entry.pr}`)
  if (moved.length > 0) events.note({ type: 'update.finished', by: 'app', pr: keyOf(ref), where: 'github', text: `Stack updated · ${moved.join(', ')} updated and pushed` })
  await loadHub(true).catch(() => undefined)
}

const resolved = async (ref: PrRef, answer: string): Promise<void> => {
  const resolution = parseResolution(answer)
  if (!resolution?.resolved) return
  // First, so the page does not say "stopped" while the pushed branch is still being read.
  await change((before) => withoutUpdate(before, repoOf(ref), ref.number))
  const pr = await loadPr(ref)
  const diffs = new Map(pr.files.map((file) => [file.path, parsePatch(file.patch ?? '')]))
  const viewed = Object.fromEntries(Object.entries(pr.viewed).map(([file, keys]) => [file, new Set(keys)]))
  await serialized(reviewFile(ref), async () => {
    const before = { ...emptyReview(), ...((await readJson(reviewFile(ref))) as Partial<ReviewState> | null) }
    const next = withResolutionStep(before, resolution, diffs, viewed, pr.headSha)
    if (next) await writeJson(reviewFile(ref), { ...next, revision: (before.revision ?? 0) + 1 })
  })
  events.note({ type: 'update.resolved', by: 'app', pr: keyOf(ref), where: 'github', text: `Claude resolved the conflict of #${ref.number} and pushed it. One step to review` })
  await loadHub(true).catch(() => undefined)
}

export const afterUpdate =
  ({ type, ref }: UpdateFollowUp): OnFinish =>
  (status, result, run) => {
    if (status !== 'done') return
    void (type === 'stack-update' ? updated(ref, result, run) : resolved(ref, result)).catch((error: unknown) => console.error(`[pr-review] the end of the stack update of ${formatPrRef(ref)} could not be kept`, error))
  }

/* ---------- Let Claude resolve it ---------- */

// In the PR's own session. A PR that has none yet gets a worktree and a session of its own: the conflict is in its branch.
const targetOf = async (ref: PrRef, branch: string): Promise<NonNullable<ReviewState['target']>> => {
  const stored = (await readJson(reviewFile(ref))) as Partial<ReviewState> | null
  if (stored?.target) return stored.target
  const host = hostOfPr(ref)
  const known = (await listTargets(repoOf(ref), branch, host)).worktrees[0]?.path
  const made = known ? null : await createWorktree(repoOf(ref), branch, ref.number, host)
  const worktree = known ?? made?.path
  if (!worktree) throw new HttpError(502, made?.error ?? `The app could not make a folder with ${branch}. Try again`)
  const target = { cwd: worktree, worktree, sessionId: randomUUID(), started: false }
  return serialized(reviewFile(ref), async () => {
    const before = { ...emptyReview(), ...((await readJson(reviewFile(ref))) as Partial<ReviewState> | null) }
    if (before.target) return before.target
    await pinPrMachine(ref)
    await writeJson(reviewFile(ref), { ...before, target: { ...target, started: true }, revision: (before.revision ?? 0) + 1 })
    return target
  })
}

const resolve = async (ref: PrRef): Promise<{ run: RunView }> => {
  const stopped = (await stoppedUpdates()).find((entry) => updateKey(entry.repo, entry.number) === keyOf(ref))
  if (!stopped) throw new HttpError(409, 'Nothing is stopped here any more')
  const prs = await openPrs()
  const pr = prs.find((candidate) => updateKey(candidate.repo, candidate.number) === keyOf(ref))
  if (!pr) throw new HttpError(409, `#${ref.number} is not in one of your projects`)
  const parent = prs.find((candidate) => candidate.repo === pr.repo && candidate.number === pr.parent)
  const busy = () => currentRun(keyOf(ref))?.status === 'running'
  if (busy()) throw new HttpError(409, 'Claude is already working on this PR')
  const target = await targetOf(ref, pr.headRef)
  if (busy()) throw new HttpError(409, 'Claude is already working on this PR')
  const onto = parent && parent.state === 'open' ? parent.headRef : (parent?.baseRef ?? pr.baseRef)
  const followUp: UpdateFollowUp = { type: 'stack-resolve', ref }
  return { run: startRun(keyOf(ref), { kind: 'restack', prompt: resolvePrompt(pr.repo, { number: pr.number, headRef: pr.headRef, worktree: target.worktree }, onto, stopped), path: target.cwd, sessionId: target.sessionId, resume: target.started, host: hostOfPr(ref) }, afterUpdate(followUp), followUp) }
}

export const updatesRoute = async (method: string, url: URL): Promise<unknown> => {
  if (url.pathname === '/updates' && method === 'GET') return { stopped: await stoppedUpdates() }
  if (url.pathname === '/updates/resolve' && method === 'POST') {
    const ref = parsePrRef(url.searchParams.get('ref') ?? '', REPO)
    if (!ref) throw new HttpError(400, 'Which pull request?')
    return resolve(ref)
  }
  throw new HttpError(404, 'Unknown update route')
}
