import type { RunRequest, RunView } from './claude.ts'
import { readJson, writeJson } from './store.ts'
import { parsePatch } from '../src/lib/diff.ts'
import { endOf } from '../src/factory/prOver.ts'
import { type AfterReview, applyOrderAnswer, failReview, finishReview, orderAfterReview, withOpenCycle, withStepsKept } from '../src/review/afterReview.ts'
import { keptOrder, placePrompt } from '../src/review/orderCheck.ts'
import { orderPrompt } from '../src/review/prompts.ts'
import { pendingFiles } from '../src/review/sections.ts'
import { openAsks } from '../src/review/threads.ts'
import { emptyReview, type ReviewState } from '../src/review/types.ts'

interface LoadedPr {
  title: string
  state: string
  baseRef: string
  headRef: string
  headSha: string
  files: { path: string; patch: string | null }[]
  viewed: Record<string, string[]>
}

export interface AfterReviewDeps {
  reviewFile: string
  label: string
  isBusy: () => boolean
  startRun: (request: RunRequest, mode: 'place' | null) => RunView
  busyWaitMs?: number
  repo: string
  number: number
  serialized: <T>(key: string, work: () => Promise<T>) => Promise<T>
  loadPr: () => Promise<LoadedPr>
  readSkill: (typesFirst: boolean) => Promise<{ text: string; typesFirst: string | null }>
  syncSkill: (text: string) => Promise<unknown>
  recordOrder: (entry: Record<string, unknown>) => Promise<unknown>
}

const BUSY_WAIT_MS = 5000
const BUSY_TRIES = 120

const stored = async (file: string): Promise<ReviewState> => ({ ...emptyReview(), ...((await readJson(file)) as Partial<ReviewState> | null) })

const save = (file: string, previous: ReviewState, next: ReviewState) => writeJson(file, { ...next, revision: (previous.revision ?? 0) + 1 })

const linesIn = (pending: { ranges: [number, number][] }[]) =>
  pending.reduce((sum, file) => sum + file.ranges.reduce((lines, [start, end]) => lines + end - start + 1, 0), 0)

const closeCycle = (deps: AfterReviewDeps, run: RunView, result: string) =>
  deps.serialized(deps.reviewFile, async () => {
    const before = await stored(deps.reviewFile)
    if (before.handledRuns.includes(run.id)) return { state: before, outcome: 'finished' as const }
    const finished = finishReview(before, run.id, result, run.finishedAt ?? new Date().toISOString(), () => ({}))
    await save(deps.reviewFile, before, finished.state)
    return finished
  })

export const closeFailedReview = (file: string, run: RunView, result: string, serialized: AfterReviewDeps['serialized']) =>
  serialized(file, async () => {
    const before = await stored(file)
    if (before.handledRuns.includes(run.id)) return
    await save(file, before, failReview(before, run.id, result, run.finishedAt ?? new Date().toISOString()))
  })

const startOrder = async (deps: AfterReviewDeps, after: AfterReview, cycleDone: number): Promise<string> => {
  const pr = await deps.loadPr()
  const end = endOf(pr.state)
  if (end) return `no order: the PR is ${end}`
  const parsed = new Map(pr.files.map((file) => [file.path, parsePatch(file.patch ?? '')]))
  const viewed = Object.fromEntries(Object.entries(pr.viewed).map(([path, keys]) => [path, new Set(keys)]))
  const pending = pendingFiles(parsed, viewed)
  const reason = `After round ${cycleDone}: Claude pushed changes`
  const skill = await deps.readSkill(after.typesFirst)
  const opened = await deps.serialized(deps.reviewFile, async () => {
    const before = await stored(deps.reviewFile)
    const decision = orderAfterReview(before, pr.headSha, after.headSha, openAsks(before), pending.length)
    if (!decision.start || !before.target) return { state: before, why: decision.start ? 'no Claude session is picked' : decision.why }
    const next = withStepsKept(withOpenCycle(before, pr.headSha))
    if (next !== before) await save(deps.reviewFile, before, next)
    return { state: next, why: null }
  })
  if (opened.why !== null) return `no order: ${opened.why}`
  const target = opened.state.target
  if (!target) return 'no order: no Claude session is picked'
  if (deps.isBusy()) return 'busy'
  const cycleNumber = opened.state.cycles.length
  const lastReviewedSha = opened.state.cycles.filter((cycle) => cycle.sentAt !== null).slice(-1)[0]?.headSha ?? null
  const context = { repo: deps.repo, number: deps.number, title: pr.title, baseRef: pr.baseRef, headRef: pr.headRef, headSha: pr.headSha, worktree: target.worktree }
  const open = opened.state.cycles[cycleNumber - 1]
  const kept = open?.sections ? keptOrder(open.sections, parsed, viewed, open.lineKeys) : null
  const toOrder = kept?.unplaced ?? pending
  if (kept && kept.unplaced.length === 0) {
    await deps.serialized(deps.reviewFile, async () => {
      const before = await stored(deps.reviewFile)
      const same = applyOrderAnswer(before, `kept-${pr.headSha}`, '```json\n{"sections":[]}\n```', true, parsed, viewed, pr.headSha)
      if (same) await save(deps.reviewFile, before, same.state)
    })
    return 'no order: nothing new is left to read, so the steps stay'
  }
  const prompt = kept
    ? placePrompt(context, kept, cycleNumber, skill.text, skill.typesFirst)
    : orderPrompt(context, pending, cycleNumber, skill.text, skill.typesFirst, reason, { stackedBranches: after.stackedBranches, lastReviewedSha })
  void deps.syncSkill(skill.text).catch((error: unknown) => console.error('[pr-review] skill sync failed', error))
  const request: RunRequest = { kind: 'order', prompt, path: target.cwd, sessionId: target.sessionId, resume: true }
  const started = deps.startRun(request, kept ? 'place' : null)
  await deps.recordOrder({
    id: started.id,
    pr: deps.label,
    cycle: cycleNumber,
    reason,
    typesFirst: after.typesFirst,
    headSha: pr.headSha,
    sessionId: started.sessionId,
    pendingFiles: toOrder.length,
    pendingLines: linesIn(toOrder),
    ...(kept ? { mode: 'place' } : {}),
    startedAt: started.startedAt,
    status: 'running',
    startedBy: 'server',
  })
  return `order started for cycle ${cycleNumber}`
}

export const afterReviewRun = async (run: RunView, result: string, after: AfterReview | null, deps: AfterReviewDeps): Promise<string> => {
  const closed = await closeCycle(deps, run, result)
  if (closed.outcome === 'blocked') return 'review held back by Claude'
  if (!after) return 'cycle closed'
  const cycleDone = closed.state.cycles.filter((cycle) => cycle.finishedAt !== null).slice(-1)[0]?.number ?? closed.state.cycles.length
  for (let attempt = 0; attempt < BUSY_TRIES; attempt++) {
    if (!deps.isBusy()) {
      const outcome = await startOrder(deps, after, cycleDone)
      if (outcome !== 'busy') return outcome
    }
    await new Promise((resolve) => setTimeout(resolve, deps.busyWaitMs ?? BUSY_WAIT_MS))
  }
  return 'no order: Claude stayed busy on this PR'
}
