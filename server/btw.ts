import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { type BtwEntry, type BtwTarget, btwKey, earlierSideTurns, parseBtwTarget, turnsToHand, withHandedTurns } from '../src/lib/btw.ts'
import { sidePrompt } from '../src/work/prompts.ts'
import { sidePromptFor } from '../src/hub/orchestrator.ts'
import { answerText } from '../src/work/work.ts'
import { ABOUT } from '../src/review/answers.ts'
import { currentRun, type OnFinish, startRun, stopRun } from './claude.ts'
import { STOPPED_BY_YOU } from '../src/factory/runText.ts'
import { improveSession } from './improve.ts'
import { jobSession } from './jobs.ts'
import { loadHub } from './hub.ts'
import { hostOfPr } from './machines.ts'
import { orchestratorSession } from './orchestrator.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { workSession } from './work.ts'

const FILE = path.join(DATA_DIR, 'btw.json')
const MAX_PER_CONVERSATION = 40
const MAX_QUESTION = 8000
const MAX_PROMPT = 60_000

type Stored = Record<string, BtwEntry[]>

const readAll = async (): Promise<Stored> => ((await readJson(FILE)) as Stored | null) ?? {}

let writing: Promise<unknown> = Promise.resolve()
const change = (key: string, apply: (entries: BtwEntry[]) => BtwEntry[]): Promise<BtwEntry[]> => {
  const next = writing.then(async () => {
    const all = await readAll()
    const entries = apply(all[key] ?? []).slice(-MAX_PER_CONVERSATION)
    await writeJson(FILE, { ...all, [key]: entries })
    return entries
  })
  writing = next.catch(() => undefined)
  return next
}

const runKey = (key: string) => `btw:${key}`

interface BtwFollowUp {
  type: 'btw'
  key: string
  id: string
  target?: BtwTarget
}

type SideAnswer = { ref: string; about: string; text: string; failed: boolean }
let keepAnswer: (answer: SideAnswer) => Promise<unknown> = async () => undefined
export const onSideAnswer = (keep: typeof keepAnswer) => {
  keepAnswer = keep
}
type WorkAnswer = { id: string; side: string; about: string; text: string; failed: boolean }
let keepWorkAnswer: (answer: WorkAnswer) => Promise<unknown> = async () => undefined
export const onWorkSideAnswer = (keep: typeof keepWorkAnswer) => {
  keepWorkAnswer = keep
}

export const isBtwFollowUp = (value: unknown): value is BtwFollowUp => {
  const followUp = value as Partial<BtwFollowUp> | null
  return typeof followUp === 'object' && followUp !== null && followUp.type === 'btw' && typeof followUp.key === 'string' && typeof followUp.id === 'string'
}

export const afterBtw =
  ({ key, id, target }: BtwFollowUp): OnFinish =>
  (status, result) => {
    const failed = status !== 'done'
    const answer = failed ? result || 'The question failed.' : answerText(result) || 'No answer.'
    void change(key, (entries) => entries.map((entry) => (entry.id === id ? { ...entry, answer, prompt: undefined, status: failed ? 'error' : 'done' } : entry)))
      .then((entries) => {
        const about = entries.find((entry) => entry.id === id)?.about
        if (about && target?.kind === 'pr') return keepAnswer({ ref: target.ref, about, text: answer, failed })
        return about && target?.kind === 'work' ? keepWorkAnswer({ id: target.id, side: id, about, text: answer, failed }) : undefined
      })
      .catch((error: unknown) => console.error('[pr-review] a side answer could not be saved', error))
      .then(() => target && startNext(target))
      .catch((error: unknown) => console.error('[pr-review] the next side question could not start', error))
  }

interface Session {
  sessionId: string
  cwd: string
  host?: string
  local?: true
}

const prSession = async (ref: string): Promise<Session | null> => {
  const found = /^([^/]+)\/([^#]+)#(\d+)$/.exec(ref)
  if (!found) return null
  const [, owner, repo, number] = found
  const review = (await readJson(path.join(DATA_DIR, `${owner}__${repo}__${number}.review.json`))) as { target?: { cwd?: string; sessionId?: string; started?: boolean } | null } | null
  const target = review?.target
  if (!target?.cwd || !target.sessionId) return null
  return { sessionId: target.sessionId, cwd: target.cwd, host: hostOfPr({ owner, repo, number: Number(number) }) }
}

const projectOf = async (target: BtwTarget): Promise<string | null> => {
  if (target.kind !== 'pr') return null
  const key = target.ref.toLowerCase()
  return (await loadHub(false)).projects.find((project) => project.prs.some((pr) => `${pr.repo}#${pr.number}`.toLowerCase() === key))?.ticket ?? null
}

const sessionOf = (target: BtwTarget): Promise<Session | null> =>
  target.kind === 'pr' ? prSession(target.ref) : target.kind === 'work' ? workSession(target.id) : target.kind === 'orchestrator' ? orchestratorSession(target.ticket) : target.kind === 'job' ? jobSession(target.id) : improveSession()

const requireTarget = (value: unknown): BtwTarget => {
  const target = parseBtwTarget(value)
  if (!target) throw new HttpError(400, 'Which conversation?')
  return target
}

export const listBtw = async (body: Record<string, unknown>) => {
  const target = requireTarget(body)
  const key = btwKey(target)
  const running = currentRun(runKey(key))?.status === 'running'
  const stored = (await readAll())[key] ?? []
  if (!running && stored.some((entry) => entry.status === 'queued')) void startNext(target).catch((error: unknown) => console.error('[pr-review] the next side question could not start', error))
  const entries = stored.map(({ prompt: _prompt, ...entry }) => (entry.status === 'running' && !running ? { ...entry, status: 'error' as const, answer: 'The answer never came back (the app restarted or the run stopped). Ask again.' } : entry))
  return { entries, running: running || entries.some((entry) => entry.status === 'queued') }
}

// One copy at a time per conversation: the next one gets the earlier answers, so a follow-up knows them.
const starting = new Map<string, Promise<unknown>>()
const startNext = (target: BtwTarget): Promise<unknown> => {
  const key = btwKey(target)
  const next = (starting.get(key) ?? Promise.resolve()).then(async () => {
    if (currentRun(runKey(key))?.status === 'running') return
    const entries = (await readAll())[key] ?? []
    const entry = entries.find((candidate) => candidate.status === 'queued')
    if (!entry) return
    const session = await sessionOf(target)
    if (!session) return change(key, (all) => all.map((candidate) => (candidate.id === entry.id ? { ...candidate, status: 'error', answer: 'Claude no longer has this conversation. Send a normal message to start again.' } : candidate)))
    await change(key, (all) => all.map((candidate) => (candidate.id === entry.id ? { ...candidate, status: 'running' } : candidate)))
    const followUp: BtwFollowUp = { type: 'btw', key, id: entry.id, target }
    const ticket = await projectOf(target).catch(() => null)
    startRun(
      runKey(key),
      { kind: 'btw', prompt: sidePromptFor(sidePrompt(entry.prompt ?? entry.question, earlierSideTurns(entries)), ticket), path: session.cwd, sessionId: randomUUID(), forkFrom: session.sessionId, resume: false, host: session.host, local: session.local },
      afterBtw(followUp),
      followUp,
    )
  })
  starting.set(
    key,
    next.catch(() => undefined),
  )
  return next
}

export const askBtw = async (body: Record<string, unknown>) => {
  const target = requireTarget(body.target)
  const question = typeof body.question === 'string' ? body.question.trim().slice(0, MAX_QUESTION) : ''
  if (!question) throw new HttpError(400, 'Write a question first')
  const about = target.kind === 'pr' && typeof body.about === 'string' && ABOUT.test(body.about) ? body.about : undefined
  const prompt = typeof body.prompt === 'string' && body.prompt.trim() ? body.prompt.slice(0, MAX_PROMPT) : undefined
  await askOnTheSide(target, question, { about, prompt })
  return listBtw(target as unknown as Record<string, unknown>)
}

// Stops what a copy answers about one thread: a waiting question is dropped, a running one is killed like any run.
export const stopBtw = async (body: Record<string, unknown>) => {
  const target = requireTarget(body.target)
  const about = typeof body.about === 'string' && ABOUT.test(body.about) ? body.about : null
  if (!about) throw new HttpError(400, 'Which thread?')
  const key = btwKey(target)
  const entries = (await readAll())[key] ?? []
  const waiting = entries.filter((entry) => entry.about === about && entry.status === 'queued')
  if (waiting.length > 0) {
    const ids = new Set(waiting.map((entry) => entry.id))
    await change(key, (all) => all.map((entry) => (ids.has(entry.id) ? { ...entry, status: 'error', answer: STOPPED_BY_YOU, prompt: undefined } : entry)))
    if (target.kind === 'pr') await keepAnswer({ ref: target.ref, about, text: STOPPED_BY_YOU, failed: true })
  }
  if (entries.some((entry) => entry.about === about && entry.status === 'running')) stopRun(runKey(key))
  return listBtw(target as unknown as Record<string, unknown>)
}

export const askOnTheSide = async (target: BtwTarget, question: string, { id = randomUUID(), about, prompt }: { id?: string; about?: string; prompt?: string }) => {
  if (!(await sessionOf(target))) throw new HttpError(409, 'Claude has not started here yet. Send a normal message first.')
  await change(btwKey(target), (entries) => [...entries, { id, question, answer: '', status: 'queued', at: new Date().toISOString(), ...(about ? { about } : {}), ...(prompt ? { prompt } : {}), ...(target.kind === 'pr' ? { handed: false } : {}) }])
  await startNext(target)
  return id
}

export const sideEntries = async (target: BtwTarget): Promise<BtwEntry[]> => (await listBtw(target as unknown as Record<string, unknown>)).entries

// The main session learns what its copies answered with your next message to it.
export const handSideTurns = async (ref: string, prompt: string): Promise<string> => {
  const key = btwKey({ kind: 'pr', ref })
  const turns = turnsToHand((await readAll())[key] ?? [])
  if (turns.length === 0) return prompt
  const ids = new Set(turns.map((turn) => turn.id))
  await change(key, (entries) => entries.map((entry) => (ids.has(entry.id) ? { ...entry, handed: true } : entry)))
  return withHandedTurns(prompt, turns)
}
