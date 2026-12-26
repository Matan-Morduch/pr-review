import type { RunRequest, RunView } from './claude.ts'
import { readJson, writeJson } from './store.ts'
import { parsePatch } from '../src/lib/diff.ts'
import { endOf } from '../src/factory/prOver.ts'
import { applyOrderAnswer } from '../src/review/afterReview.ts'
import { checkOrder, repairPrompt } from '../src/review/orderCheck.ts'
import { placedText } from '../src/review/orderUndo.ts'
import { UNSORTED_ID } from '../src/review/sections.ts'
import { emptyReview, type ReviewState } from '../src/review/types.ts'

export type OrderMode = 'place' | 'repair' | null

export interface AfterOrderDeps {
  reviewFile: string
  label: string
  isBusy: () => boolean
  startRepair: (request: RunRequest) => RunView
  serialized: <T>(key: string, work: () => Promise<T>) => Promise<T>
  loadPr: () => Promise<{ state: string; headSha: string; files: { path: string; patch: string | null }[]; viewed: Record<string, string[]> }>
  orderEntry: (id: string) => Promise<Record<string, unknown> | null>
  recordOrder: (entry: Record<string, unknown>) => Promise<unknown>
  note?: (text: string, cycle: number) => void
}

const stored = async (file: string): Promise<ReviewState> => ({ ...emptyReview(), ...((await readJson(file)) as Partial<ReviewState> | null) })

export const afterOrderRun = async (run: RunView, answer: string, mode: OrderMode, deps: AfterOrderDeps): Promise<string> => {
  const pr = await deps.loadPr()
  const diffs = new Map(pr.files.map((file) => [file.path, parsePatch(file.patch ?? '')]))
  const viewed = Object.fromEntries(Object.entries(pr.viewed).map(([path, keys]) => [path, new Set(keys)]))
  const asked = await deps.orderEntry(run.id)
  // A review prepared by itself replaces nothing, so there is nothing to undo.
  const auto = asked?.startedBy === 'server' && mode !== 'repair' && asked.prepared !== true
  const applied = await deps.serialized(deps.reviewFile, async () => {
    const before = await stored(deps.reviewFile)
    if (before.handledRuns.includes(run.id)) return null
    const next = applyOrderAnswer(before, run.id, answer, mode === 'place', diffs, viewed, pr.headSha, auto ? 'auto' : mode === 'repair' ? 'repair' : 'you')
    if (next) await writeJson(deps.reviewFile, { ...next.state, revision: (before.revision ?? 0) + 1 })
    return next
  })
  if (!applied) return 'not applied: already handled, or no open cycle'
  const findings = checkOrder(applied.sections)
  if (auto) deps.note?.(mode === 'place' ? placedText(answer) : 'New lines placed after your review', applied.state.cycles.length)
  const finishedAt = run.finishedAt ?? new Date().toISOString()
  await deps.recordOrder({
    id: run.id,
    finishedAt,
    durationMs: Date.parse(finishedAt) - Date.parse(run.startedAt),
    toolCalls: run.events.filter((event) => event.t === 'tool').length,
    status: 'done',
    sections: applied.sections.length,
    unsortedLines: Object.values(applied.sections.find((section) => section.id === UNSORTED_ID)?.keys ?? {}).flat().length,
    findings,
    ...(applied.placed > 0 ? { placedByApp: applied.placed } : {}),
    appliedBy: 'server',
  })
  const outcome = `order applied: ${applied.sections.length} steps, ${findings.length} problem${findings.length === 1 ? '' : 's'}`
  const target = applied.state.target
  const end = endOf(pr.state)
  if (findings.length === 0 || mode !== null || !target) return outcome
  if (end) return `${outcome}; no repair: the PR is ${end}`
  if (deps.isBusy()) return `${outcome}; no repair: Claude is busy on this PR`
  const typesFirst = asked?.typesFirst === true
  const started = deps.startRepair({ kind: 'order', prompt: repairPrompt(findings, typesFirst), path: target.cwd, sessionId: target.sessionId, resume: true })
  await deps.recordOrder({
    id: started.id,
    pr: deps.label,
    cycle: typeof asked?.cycle === 'number' ? asked.cycle : applied.state.cycles.length,
    reason: `Repair: the app found ${findings.length} problem${findings.length === 1 ? '' : 's'} in the steps`,
    typesFirst,
    headSha: pr.headSha,
    sessionId: started.sessionId,
    pendingFiles: typeof asked?.pendingFiles === 'number' ? asked.pendingFiles : 0,
    pendingLines: typeof asked?.pendingLines === 'number' ? asked.pendingLines : 0,
    startedAt: started.startedAt,
    status: 'running',
    mode: 'repair',
    stepsBefore: applied.sections.length,
    findingsBefore: findings.length,
    repairFindings: findings,
    first: applied.plans,
    startedBy: 'server',
  })
  return `${outcome}; repair started`
}
