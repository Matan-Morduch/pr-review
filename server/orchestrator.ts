import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { currentRun, type OnFinish, startRun, stopRun } from './claude.ts'
import { loadHub } from './hub.ts'
import { machineOfProject } from './machines.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { repoRoot } from './vm.ts'
import {
  FALLBACK_FOR_MS,
  modelNow,
  ORCHESTRATOR_FALLBACK,
  ORCHESTRATOR_MODEL,
  type OrchestratorMessage,
  orchestratorPrompt,
  type OrchestratorView,
  ranOut,
} from '../src/hub/orchestrator.ts'

const FILE = path.join(DATA_DIR, 'orchestrators.json')
const TICKET_ID = /^[A-Z][A-Z0-9]*-\d+$/
const MAX_TEXT = 20_000
const MAX_MESSAGES = 400

interface Stored {
  sessionId: string | null
  cwd: string | null
  machine: string | null
  started: boolean
  fallbackUntil: string | null
  messages: OrchestratorMessage[]
}

const EMPTY: Stored = { sessionId: null, cwd: null, machine: null, started: false, fallbackUntil: null, messages: [] }

const readAll = async (): Promise<Record<string, Stored>> => ((await readJson(FILE)) as Record<string, Stored> | null) ?? {}

let writing: Promise<unknown> = Promise.resolve()
const change = (ticket: string, apply: (stored: Stored) => Stored): Promise<Stored> => {
  const next = writing.then(async () => {
    const all = await readAll()
    const stored = apply({ ...EMPTY, ...all[ticket] })
    await writeJson(FILE, { ...all, [ticket]: { ...stored, messages: stored.messages.slice(-MAX_MESSAGES) } })
    return stored
  })
  writing = next.catch(() => undefined)
  return next
}

export const requireTicket = (value: unknown): string => {
  const ticket = String(value ?? '').trim().toUpperCase()
  if (!TICKET_ID.test(ticket)) throw new HttpError(400, 'Enter a ticket id like ANCR-1234')
  return ticket
}

export const orchestratorKey = (ticket: string) => `orchestrator:${ticket.toLowerCase()}`

export const loadOrchestrator = async (ticket: string): Promise<OrchestratorView> => {
  const stored = { ...EMPTY, ...(await readAll())[ticket] }
  const machine = await machineOfProject(ticket)
  return {
    ticket,
    machine: machine.name,
    cwd: stored.cwd,
    started: stored.started,
    running: currentRun(orchestratorKey(ticket))?.status === 'running',
    model: modelNow(stored.fallbackUntil, Date.now()),
    fallbackUntil: stored.fallbackUntil,
    messages: stored.messages,
  }
}

const sessionsOf = async (repo: string, numbers: number[]) => {
  const [owner, name] = repo.split('/')
  const found = new Map<number, string>()
  await Promise.all(
    numbers.map(async (number) => {
      const review = (await readJson(path.join(DATA_DIR, `${owner}__${name}__${number}.review.json`))) as { target?: { sessionId?: string } | null } | null
      if (review?.target?.sessionId) found.set(number, review.target.sessionId.slice(0, 8))
    }),
  )
  return found
}

const send = async (ticket: string, text: string, model: string, retried: boolean): Promise<void> => {
  const key = orchestratorKey(ticket)
  const machine = await machineOfProject(ticket)
  const project = (await loadHub(false)).projects.find((candidate) => candidate.ticket === ticket)
  if (!project) throw new HttpError(404, `${ticket} is not one of your projects`)
  const before = { ...EMPTY, ...(await readAll())[ticket] }
  const moved = before.machine !== null && before.machine !== machine.id
  const repo = project.prs[0]?.repo ?? process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
  const cwd = !moved && before.cwd ? before.cwd : ((await repoRoot(repo, machine.host)).root ?? null)
  if (!cwd) throw new HttpError(409, `No clone of ${repo} found on ${machine.name}`)
  const first = moved || !before.started
  const sessionId = !moved && before.sessionId ? before.sessionId : randomUUID()
  const sessions = await sessionsOf(repo, project.prs.map((pr) => pr.number))
  const prompt = orchestratorPrompt({ first, project, machine: machine.name, sessionOf: (number) => sessions.get(number) ?? null, at: new Date().toISOString(), message: text })
  await change(ticket, (stored) => ({
    ...stored,
    cwd,
    sessionId,
    machine: machine.id,
    started: first ? false : stored.started,
    messages: retried ? stored.messages : [...stored.messages, { role: 'me', text, at: new Date().toISOString() }],
  }))
  const fallback = model === ORCHESTRATOR_MODEL ? ORCHESTRATOR_FALLBACK : undefined
  const followUp: OrchestratorFollowUp = { type: 'orchestrator', ticket, text, model, retried }
  startRun(key, { kind: 'orchestrator', prompt, path: cwd, sessionId, resume: !first, host: machine.host, model, fallbackModel: fallback }, afterOrchestrator(followUp), followUp)
}

interface OrchestratorFollowUp {
  type: 'orchestrator'
  ticket: string
  text: string
  model: string
  retried: boolean
}

export const isOrchestratorFollowUp = (value: unknown): value is OrchestratorFollowUp => {
  const followUp = value as Partial<OrchestratorFollowUp> | null
  return (
    typeof followUp === 'object' &&
    followUp !== null &&
    followUp.type === 'orchestrator' &&
    typeof followUp.ticket === 'string' &&
    TICKET_ID.test(followUp.ticket) &&
    typeof followUp.text === 'string' &&
    typeof followUp.model === 'string' &&
    typeof followUp.retried === 'boolean'
  )
}

export const afterOrchestrator =
  ({ ticket, text, model, retried }: OrchestratorFollowUp): OnFinish =>
  (status, result) => {
    if (status === 'error' && !retried && model === ORCHESTRATOR_MODEL && ranOut(result)) {
      void change(ticket, (stored) => ({ ...stored, fallbackUntil: new Date(Date.now() + FALLBACK_FOR_MS).toISOString() }))
        .then(() => send(ticket, text, ORCHESTRATOR_FALLBACK, true))
        .catch((error: unknown) => console.error(`[pr-review] ${orchestratorKey(ticket)} could not retry on the fallback model`, error))
      return
    }
    void change(ticket, (stored) => ({
      ...stored,
      started: stored.started || status === 'done',
      messages: [...stored.messages, { role: 'claude', text: result || 'No answer.', at: new Date().toISOString(), failed: status === 'error' || undefined, model }],
    }))
  }

export const runOrchestrator = async (ticket: string, body: Record<string, unknown>): Promise<OrchestratorView> => {
  if (currentRun(orchestratorKey(ticket))?.status === 'running') throw new HttpError(409, 'The orchestrator is already working')
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, MAX_TEXT) : ''
  if (!text) throw new HttpError(400, 'Write a message first')
  const stored = { ...EMPTY, ...(await readAll())[ticket] }
  await send(ticket, text, modelNow(stored.fallbackUntil, Date.now()), false)
  return loadOrchestrator(ticket)
}

export const stopOrchestrator = async (ticket: string): Promise<OrchestratorView> => {
  stopRun(orchestratorKey(ticket))
  return loadOrchestrator(ticket)
}

export const resetOrchestrator = async (ticket: string): Promise<OrchestratorView> => {
  if (currentRun(orchestratorKey(ticket))?.status === 'running') throw new HttpError(409, 'Stop the orchestrator first')
  await change(ticket, (stored) => ({ ...EMPTY, fallbackUntil: stored.fallbackUntil }))
  return loadOrchestrator(ticket)
}
