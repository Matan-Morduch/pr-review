import { parsePlan } from './sections'
import type { SectionPlan } from './types'

// "Try on a pull request" in the rules editor: an order made with the rules not saved yet, shown and never applied.

export interface OrderTryStore {
  pr: string
  runId: string
  key: string
  startedAt: string
  // Steps of the pull request's current order, to compare; null when it has none.
  current: number | null
  // The answer, once the run ended; a run that went on through a restart is read from the run instead.
  result?: { ok: boolean; text: string; at: string }
}

export interface TriedStep {
  title: string
  tag: string | null
  what: string
  depth: number
  files: string[]
}

export type OrderTryView =
  | { state: 'none' }
  | { state: 'running'; pr: string; startedAt: string; current: number | null }
  | { state: 'done'; pr: string; startedAt: string; current: number | null; steps: TriedStep[] }
  | { state: 'failed'; pr: string; startedAt: string; current: number | null; error: string }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export const orderTryFrom = (raw: unknown): OrderTryStore | null => {
  if (!isObject(raw) || typeof raw.pr !== 'string' || typeof raw.runId !== 'string' || typeof raw.key !== 'string' || typeof raw.startedAt !== 'string') return null
  const result = isObject(raw.result) && typeof raw.result.ok === 'boolean' && typeof raw.result.text === 'string' && typeof raw.result.at === 'string' ? { ok: raw.result.ok, text: raw.result.text, at: raw.result.at } : undefined
  return { pr: raw.pr, runId: raw.runId, key: raw.key, startedAt: raw.startedAt, current: typeof raw.current === 'number' ? raw.current : null, ...(result ? { result } : {}) }
}

const rangeText = (range: SectionPlan['ranges'][number]) => (range.start === undefined ? range.path : `${range.path}:${range.start}${range.end !== undefined && range.end !== range.start ? `-${range.end}` : ''}`)

export const triedSteps = (plans: readonly SectionPlan[]): TriedStep[] => {
  const parents = new Map(plans.map((plan) => [plan.id, plan.parent]))
  const depthOf = (id: string): number => {
    let depth = 0
    let at = parents.get(id) ?? null
    const seen = new Set([id])
    while (at !== null && parents.has(at) && !seen.has(at)) {
      seen.add(at)
      depth += 1
      at = parents.get(at) ?? null
    }
    return depth
  }
  return plans.map((plan) => ({ title: plan.title, tag: plan.tag ?? null, what: plan.why, depth: depthOf(plan.id), files: plan.ranges.map(rangeText) }))
}

// The run as it is now: `run` is the app's run under the try's key, when it still knows one.
export const orderTryView = (stored: OrderTryStore | null, run: { id: string; status: 'running' | 'done' | 'error'; result: string | null } | null): OrderTryView => {
  if (!stored) return { state: 'none' }
  const base = { pr: stored.pr, startedAt: stored.startedAt, current: stored.current }
  const mine = run && run.id === stored.runId ? run : null
  const ended = stored.result ?? (mine && mine.status !== 'running' ? { ok: mine.status === 'done', text: mine.result ?? '' } : null)
  if (!ended) return mine ? { state: 'running', ...base } : { state: 'failed', ...base, error: 'The try was lost when the app restarted. Try again.' }
  if (!ended.ok) return { state: 'failed', ...base, error: ended.text.trim().slice(-400) || 'Claude stopped without an answer.' }
  try {
    return { state: 'done', ...base, steps: triedSteps(parsePlan(ended.text)) }
  } catch (failure) {
    return { state: 'failed', ...base, error: failure instanceof Error ? failure.message : String(failure) }
  }
}

export const TRY_KEY_PREFIX = 'order-try:'
