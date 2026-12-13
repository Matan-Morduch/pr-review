import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { type BtwEntry, type BtwTarget, btwKey, earlierSideTurns, parseBtwTarget } from '../src/lib/btw.ts'
import { sidePrompt } from '../src/work/prompts.ts'
import { answerText } from '../src/work/work.ts'
import { currentRun, type OnFinish, startRun } from './claude.ts'
import { improveSession } from './improve.ts'
import { jobSession } from './jobs.ts'
import { hostOfPr } from './machines.ts'
import { orchestratorSession } from './orchestrator.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { workSession } from './work.ts'

const FILE = path.join(DATA_DIR, 'btw.json')
const MAX_PER_CONVERSATION = 40
const MAX_QUESTION = 8000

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
}

export const isBtwFollowUp = (value: unknown): value is BtwFollowUp => {
  const followUp = value as Partial<BtwFollowUp> | null
  return typeof followUp === 'object' && followUp !== null && followUp.type === 'btw' && typeof followUp.key === 'string' && typeof followUp.id === 'string'
}

export const afterBtw =
  ({ key, id }: BtwFollowUp): OnFinish =>
  (status, result) => {
    const answer = status === 'done' ? answerText(result) || 'No answer.' : result || 'The /btw question failed.'
    void change(key, (entries) => entries.map((entry) => (entry.id === id ? { ...entry, answer, status: status === 'done' ? 'done' : 'error' } : entry))).catch((error: unknown) => console.error('[pr-review] a /btw answer could not be saved', error))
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

const sessionOf = (target: BtwTarget): Promise<Session | null> =>
  target.kind === 'pr' ? prSession(target.ref) : target.kind === 'work' ? workSession(target.id) : target.kind === 'orchestrator' ? orchestratorSession(target.ticket) : target.kind === 'job' ? jobSession(target.id) : improveSession()

const requireTarget = (value: unknown): BtwTarget => {
  const target = parseBtwTarget(value)
  if (!target) throw new HttpError(400, 'Which conversation?')
  return target
}

export const listBtw = async (body: Record<string, unknown>) => {
  const key = btwKey(requireTarget(body))
  const running = currentRun(runKey(key))?.status === 'running'
  const entries = ((await readAll())[key] ?? []).map((entry) => (entry.status === 'running' && !running ? { ...entry, status: 'error' as const, answer: 'The answer never came back (the app restarted or the run stopped). Ask again.' } : entry))
  return { entries, running }
}

export const askBtw = async (body: Record<string, unknown>) => {
  const target = requireTarget(body.target)
  const question = typeof body.question === 'string' ? body.question.trim().slice(0, MAX_QUESTION) : ''
  if (!question) throw new HttpError(400, 'Write the question after /btw')
  const key = btwKey(target)
  if (currentRun(runKey(key))?.status === 'running') throw new HttpError(409, 'A /btw question is already being answered here. Wait for it.')
  const session = await sessionOf(target)
  if (!session) throw new HttpError(409, 'This conversation has no Claude session yet. Send a normal message first.')
  const id = randomUUID()
  const earlier = earlierSideTurns((await readAll())[key] ?? [])
  await change(key, (entries) => [...entries, { id, question, answer: '', status: 'running', at: new Date().toISOString() }])
  const followUp: BtwFollowUp = { type: 'btw', key, id }
  startRun(runKey(key), { kind: 'btw', prompt: sidePrompt(question, earlier), path: session.cwd, sessionId: randomUUID(), forkFrom: session.sessionId, resume: false, host: session.host, local: session.local }, afterBtw(followUp), followUp)
  return listBtw(target as unknown as Record<string, unknown>)
}
