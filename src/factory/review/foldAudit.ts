import type { AppEvent } from '../events'
import type { FoldKind } from '../mechanical'

export interface FoldLine {
  kind: 'add' | 'del' | 'ctx'
  no: number | null
  text: string
}

export interface FoldedStep {
  pr: string
  key: string
  title: string
  kind: FoldKind
  note: string
  files: { path: string; lines: FoldLine[] }[]
}

export interface PoolEntry extends FoldedStep {
  at: string
}

export interface Audit {
  id: string
  day: string
  pickedAt: string
  step: PoolEntry
  verdict: 'fine' | 'logic' | null
  answeredAt: string | null
}

export interface FoldStore {
  pool: PoolEntry[]
  audits: Audit[]
}

const DAY_MS = 24 * 60 * 60_000
const KEEP_MS = 7 * DAY_MS
const MAX_POOL = 120
const MAX_AUDITS = 400

const idOf = (step: Pick<FoldedStep, 'pr' | 'key'>) => `${step.pr}|${step.key}`

// A step enters the pool the first time it folds. The text is kept, so it can be checked after the PR moved on or merged.
export const withFolded = (store: FoldStore, folded: readonly FoldedStep[], now: string): FoldStore => {
  const known = new Set([...store.pool.map(idOf), ...store.audits.map((audit) => idOf(audit.step))])
  const fresh = folded.filter((step) => !known.has(idOf(step)))
  return fresh.length === 0 ? store : { ...store, pool: [...store.pool, ...fresh.map((step) => ({ ...step, at: now }))].slice(-MAX_POOL) }
}

const seedOf = (text: string): number => {
  let hash = 2166136261
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 16777619)
  return (hash ^ (hash >>> 15)) >>> 0
}

export const openAudit = (store: FoldStore): Audit | null => store.audits.find((audit) => audit.verdict === null) ?? null

// One a day, by the day: asking twice gives the same step. A check you did not answer stays, no second one comes on top.
export const withAuditOfDay = (store: FoldStore, day: string, now: string): FoldStore => {
  const pool = store.pool.filter((step) => Date.parse(now) - Date.parse(step.at) < KEEP_MS)
  if (openAudit(store) || store.audits.some((audit) => audit.day === day)) return pool.length === store.pool.length ? store : { ...store, pool }
  const today = pool.filter((step) => Date.parse(now) - Date.parse(step.at) < DAY_MS)
  const from = [...(today.length > 0 ? today : pool)].sort((left, right) => idOf(left).localeCompare(idOf(right)))
  const step = from[seedOf(day) % Math.max(1, from.length)]
  if (!step) return pool.length === store.pool.length ? store : { ...store, pool }
  const audit: Audit = { id: `${day}-${seedOf(idOf(step)).toString(36)}`, day, pickedAt: now, step, verdict: null, answeredAt: null }
  return { pool: pool.filter((candidate) => candidate !== step), audits: [...store.audits, audit].slice(-MAX_AUDITS) }
}

export const withVerdict = (store: FoldStore, id: string, verdict: 'fine' | 'logic', now: string): FoldStore => ({ ...store, audits: store.audits.map((audit) => (audit.id === id ? { ...audit, verdict, answeredAt: now } : audit)) })

export const FOLD_AUDIT = 'fold.audit'

export const auditCount = (events: readonly AppEvent[], from: string, to: string): { checked: number; hiddenLogic: number } => {
  const inside = events.filter((event) => event.type === FOLD_AUDIT && event.at >= from && event.at < to)
  return { checked: inside.length, hiddenLogic: inside.filter((event) => event.data?.hidLogic === true).length }
}

export const WHY_FOLDED: Record<FoldKind, string> = {
  rename: 'Folded as a rename: every line is the same apart from the names, and no old name is left',
  move: 'Folded as a move: the same block, word for word, left one place and came to another',
  generated: 'Folded as generated code: the generator writes the same',
}
