import type { RunRequest, RunView } from './claude.ts'
import { HttpError, readJson, writeJson } from './store.ts'
import { endOf } from '../src/factory/prOver.ts'
import { parsePatch } from '../src/lib/diff.ts'
import { mapOpenCycle, withOpenCycle } from '../src/review/afterReview.ts'
import { orderPrompt } from '../src/review/prompts.ts'
import { pendingFiles } from '../src/review/sections.ts'
import type { SessionPick } from '../src/review/sessionPick.ts'
import { emptyReview, openCycle, type ReviewState, type ReviewTarget } from '../src/review/types.ts'

export interface PrepareDeps {
  reviewFile: string
  label: string
  isBusy: () => boolean
  serialized: <T>(key: string, work: () => Promise<T>) => Promise<T>
  loadPr: () => Promise<{ title: string; state: string; baseRef: string; headRef: string; headSha: string; files: { path: string; patch: string | null }[]; viewed: Record<string, string[]> }>
  /** The commits whose review was ordered before, by the app or by you. */
  orderedShas: () => Promise<string[]>
  pick: (branch: string) => Promise<SessionPick>
  startSession: (branch: string) => Promise<ReviewTarget>
  pinMachine: () => Promise<unknown>
  typesFirst: () => Promise<boolean>
  readSkill: (typesFirst: boolean) => Promise<{ text: string; typesFirst: string | null }>
  stackedBranches: () => Promise<string[]>
  startRun: (request: RunRequest) => RunView
  recordOrder: (entry: Record<string, unknown>) => Promise<unknown>
}

const stored = async (file: string): Promise<ReviewState> => ({ ...emptyReview(), ...((await readJson(file)) as Partial<ReviewState> | null) })
const REASON = 'Prepared before you open it'

const targetFor = async (deps: PrepareDeps, branch: string): Promise<ReviewTarget> => {
  const known = (await stored(deps.reviewFile)).target
  if (known) return known
  const pick = await deps.pick(branch)
  // Which of two sessions it is, or whether one in a terminal may be used, stays your choice.
  if ('ask' in pick && !pick.fresh) throw new HttpError(409, pick.ask)
  const target = 'use' in pick ? pick.use : await deps.startSession(branch)
  return deps.serialized(deps.reviewFile, async () => {
    const before = await stored(deps.reviewFile)
    if (before.target) return before.target
    await deps.pinMachine()
    await writeJson(deps.reviewFile, { ...before, target, revision: (before.revision ?? 0) + 1 })
    return target
  })
}

/** Orders the first review of a PR before you open it. Null: Claude first gets a session of its own there, so ask again when that is done. */
export const prepareReview = async (sha: string, deps: PrepareDeps): Promise<RunView | null> => {
  const pr = await deps.loadPr()
  if (endOf(pr.state)) throw new HttpError(409, `This pull request is ${pr.state}`)
  if (pr.headSha !== sha) throw new HttpError(409, 'New commits landed since')
  if ((await deps.orderedShas()).includes(sha)) throw new HttpError(409, 'The review of this commit was prepared before')
  const diffs = new Map(pr.files.map((file) => [file.path, parsePatch(file.patch ?? '')]))
  const pending = pendingFiles(diffs, Object.fromEntries(Object.entries(pr.viewed).map(([path, keys]) => [path, new Set(keys)])))
  if (pending.length === 0) throw new HttpError(409, 'Nothing is left to read')
  await targetFor(deps, pr.headRef)
  if (deps.isBusy()) return null
  const typesFirst = await deps.typesFirst()
  const [skill, stackedBranches] = await Promise.all([deps.readSkill(typesFirst), deps.stackedBranches()])
  return deps.serialized(deps.reviewFile, async () => {
    const before = await stored(deps.reviewFile)
    const { target } = before
    if (!target || deps.isBusy()) return null
    // You were faster: what you began is yours.
    const open = openCycle(before)
    if (before.cycles.length > 1 || before.cycles.some((cycle) => cycle.sentAt !== null) || open?.sections || (open && open.preparedBy !== 'app')) throw new HttpError(409, 'You already began this review')
    const next = mapOpenCycle(withOpenCycle(before, sha), (cycle) => ({ ...cycle, headSha: sha, preparedBy: 'app' }))
    await writeJson(deps.reviewFile, { ...next, revision: (before.revision ?? 0) + 1 })
    const [repo, number] = deps.label.split('#')
    const context = { repo, number: Number(number), title: pr.title, baseRef: pr.baseRef, headRef: pr.headRef, headSha: sha, worktree: target.worktree }
    const started = deps.startRun({ kind: 'order', prompt: orderPrompt(context, pending, next.cycles.length, skill.text, skill.typesFirst, '', { stackedBranches }), path: target.cwd, sessionId: target.sessionId, resume: target.started })
    await deps.recordOrder({
      id: started.id,
      pr: deps.label,
      cycle: next.cycles.length,
      reason: REASON,
      typesFirst,
      headSha: sha,
      sessionId: started.sessionId,
      pendingFiles: pending.length,
      pendingLines: pending.reduce((sum, file) => sum + file.ranges.reduce((lines, [start, end]) => lines + end - start + 1, 0), 0),
      startedAt: started.startedAt,
      status: 'running',
      startedBy: 'server',
      prepared: true,
    })
    return started
  })
}
