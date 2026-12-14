import type { RunRequest, RunView } from './claude.ts'
import { readJson, writeJson } from './store.ts'
import { parsePatch } from '../src/lib/diff.ts'
import { endOf } from '../src/factory/prOver.ts'
import { applyOrderAnswer } from '../src/review/afterReview.ts'
import { keptOrder, placePrompt } from '../src/review/orderCheck.ts'
import { mayPlace } from '../src/review/orderUndo.ts'
import { emptyReview, openCycle, type ReviewState } from '../src/review/types.ts'

export interface PlaceDeps {
  reviewFile: string
  label: string
  isBusy: () => boolean
  serialized: <T>(key: string, work: () => Promise<T>) => Promise<T>
  loadPr: () => Promise<{ title: string; state: string; baseRef: string; headRef: string; headSha: string; files: { path: string; patch: string | null }[]; viewed: Record<string, string[]> }>
  readSkill: (typesFirst: boolean) => Promise<{ text: string; typesFirst: string | null }>
  lastTypesFirst: () => Promise<boolean>
  startRun: (request: RunRequest) => RunView
  recordOrder: (entry: Record<string, unknown>) => Promise<unknown>
}

const NOTHING_NEW = '```json\n{"sections":[]}\n```'
const stored = async (file: string): Promise<ReviewState> => ({ ...emptyReview(), ...((await readJson(file)) as Partial<ReviewState> | null) })

// Keeps the steps you read and gives only the new lines a place. 'busy' means: worth trying again later.
export const placeNewLines = async (deps: PlaceDeps): Promise<string> => {
  if (deps.isBusy()) return 'busy'
  if (!openCycle(await stored(deps.reviewFile))?.sections) return 'no order'
  const pr = await deps.loadPr()
  if (endOf(pr.state)) return `the PR is ${pr.state}`
  const diffs = new Map(pr.files.map((file) => [file.path, parsePatch(file.patch ?? '')]))
  const viewed = Object.fromEntries(Object.entries(pr.viewed).map(([path, keys]) => [path, new Set(keys)]))
  const typesFirst = await deps.lastTypesFirst()
  const skill = await deps.readSkill(typesFirst)
  return deps.serialized(deps.reviewFile, async () => {
    const state = await stored(deps.reviewFile)
    const decision = mayPlace(state, pr.headSha)
    if (!decision.place) return decision.why
    const open = openCycle(state)
    const { target } = state
    if (!open?.sections || !target) return 'no order'
    const kept = keptOrder(open.sections, diffs, viewed, open.lineKeys)
    if (kept.unplaced.length === 0) {
      const same = applyOrderAnswer(state, `kept-${pr.headSha}`, NOTHING_NEW, true, diffs, viewed, pr.headSha)
      if (same) await writeJson(deps.reviewFile, { ...same.state, revision: (state.revision ?? 0) + 1 })
      return 'kept'
    }
    if (deps.isBusy()) return 'busy'
    const [repo, number] = deps.label.split('#')
    const prompt = placePrompt({ repo, number: Number(number), title: pr.title, baseRef: pr.baseRef, headRef: pr.headRef, headSha: pr.headSha, worktree: target.worktree }, kept, open.number, skill.text, skill.typesFirst)
    const started = deps.startRun({ kind: 'order', prompt, path: target.cwd, sessionId: target.sessionId, resume: target.started })
    await deps.recordOrder({
      id: started.id,
      pr: deps.label,
      cycle: open.number,
      reason: 'New commits landed: place the new lines',
      typesFirst,
      headSha: pr.headSha,
      sessionId: started.sessionId,
      pendingFiles: kept.unplaced.length,
      pendingLines: kept.unplaced.reduce((sum, file) => sum + file.ranges.reduce((lines, [start, end]) => lines + end - start + 1, 0), 0),
      startedAt: started.startedAt,
      status: 'running',
      startedBy: 'server',
      mode: 'place',
    })
    return 'started'
  })
}
