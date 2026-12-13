export type BtwTarget = { kind: 'pr'; ref: string } | { kind: 'work'; id: string } | { kind: 'orchestrator'; ticket: string } | { kind: 'job'; id: string } | { kind: 'improve' }

export interface BtwEntry {
  id: string
  question: string
  answer: string
  status: 'running' | 'done' | 'error'
  at: string
}

const BTW = /^\/btw(?:\s+|$)([\s\S]*)$/i
const PR_REF = /^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*#\d+$/
const WORK_ID = /^w-[a-z0-9]{6,20}$/
const TICKET = /^[A-Z][A-Z0-9]*-\d+$/
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export const btwQuestion = (text: string): string | null => {
  const found = BTW.exec(text.trim())
  return found ? found[1].trim() : null
}

export const isBtw = (text: string): boolean => btwQuestion(text) !== null

export const btwKey = (target: BtwTarget): string =>
  target.kind === 'pr' ? `pr:${target.ref.toLowerCase()}` : target.kind === 'work' ? `work:${target.id}` : target.kind === 'orchestrator' ? `orchestrator:${target.ticket}` : target.kind === 'job' ? `job:${target.id}` : 'improve'

export const parseBtwTarget = (value: unknown): BtwTarget | null => {
  const raw = value as Record<string, unknown> | null
  if (typeof raw !== 'object' || raw === null) return null
  if (raw.kind === 'pr' && typeof raw.ref === 'string' && PR_REF.test(raw.ref)) return { kind: 'pr', ref: raw.ref }
  if (raw.kind === 'work' && typeof raw.id === 'string' && WORK_ID.test(raw.id)) return { kind: 'work', id: raw.id }
  if (raw.kind === 'orchestrator' && typeof raw.ticket === 'string' && TICKET.test(raw.ticket.toUpperCase())) return { kind: 'orchestrator', ticket: raw.ticket.toUpperCase() }
  if (raw.kind === 'job' && typeof raw.id === 'string' && JOB_ID.test(raw.id)) return { kind: 'job', id: raw.id }
  if (raw.kind === 'improve') return { kind: 'improve' }
  return null
}

export interface SideTurn {
  question: string
  answer: string
}

const MAX_EARLIER = 6
const MAX_EARLIER_ANSWER = 4000
const MAX_EARLIER_TEXT = 12_000

export const earlierSideTurns = (entries: readonly BtwEntry[]): SideTurn[] => {
  const kept: SideTurn[] = []
  let room = MAX_EARLIER_TEXT
  for (const entry of entries.filter((candidate) => candidate.status === 'done').slice(-MAX_EARLIER).reverse()) {
    const turn = { question: entry.question, answer: entry.answer.length > MAX_EARLIER_ANSWER ? `${entry.answer.slice(0, MAX_EARLIER_ANSWER)} […]` : entry.answer }
    room -= turn.question.length + turn.answer.length
    if (room < 0 && kept.length > 0) break
    kept.unshift(turn)
  }
  return kept
}

export const BTW_HINT = 'Start with /btw to ask a copy of Claude on the side, even while it works'
