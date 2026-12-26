import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { currentRun, startRun, stopRun } from './claude.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { handOver, type HubToolNote, type ImproveMessage, improvePrompt, type ImproveView, noteKey } from '../src/hub/improve.ts'
import { feedbackReport } from '../src/review/feedbackReport.ts'
import { emptyReview, type OrderEntry, type ReviewState } from '../src/review/types.ts'
import { rulesText, typesFirstText } from './orderRules.ts'

export const IMPROVE_KEY = 'improve'
const FILE = path.join(DATA_DIR, 'improve.json')
const REVIEW_FILE = /^([A-Za-z0-9._-]+)__([A-Za-z0-9._-]+)__(\d+)\.review\.json$/
const MAX_TEXT = 20_000

interface Stored {
  sessionId: string | null
  cwd: string | null
  started: boolean
  where?: 'mac'
  lastReviewAt: string | null
  handled: Record<string, string>
  messages: ImproveMessage[]
}

const EMPTY: Stored = { sessionId: null, cwd: null, started: false, lastReviewAt: null, handled: {}, messages: [] }
const NOTE_KEY = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+#\d+:\d+$/
const MAX_KEYS = 2000

const readStored = async (): Promise<Stored> => ({ ...EMPTY, ...((await readJson(FILE)) as Partial<Stored> | null) })

let writing: Promise<unknown> = Promise.resolve()
const change = (apply: (stored: Stored) => Stored): Promise<Stored> => {
  const next = writing.then(async () => {
    const stored = apply(await readStored())
    await writeJson(FILE, stored)
    return stored
  })
  writing = next.catch(() => undefined)
  return next
}

const sessionsWithNotes = async (): Promise<{ pr: string; state: ReviewState }[]> => {
  const names = await readdir(DATA_DIR).catch(() => [] as string[])
  const loaded = await Promise.all(
    names.map(async (name) => {
      const match = REVIEW_FILE.exec(name)
      if (!match) return null
      const state = { ...emptyReview(), ...((await readJson(path.join(DATA_DIR, name))) as Partial<ReviewState> | null) }
      return (state.toolNotes?.length ?? 0) > 0 ? { pr: `${match[1]}/${match[2]}#${match[3]}`, state } : null
    }),
  )
  return loaded.filter((entry) => entry !== null)
}

const notesOf = (sessions: { pr: string; state: ReviewState }[]): HubToolNote[] =>
  sessions.flatMap(({ pr, state }) => (state.toolNotes ?? []).map((note) => ({ ...note, pr })))

export const loadImprove = async (): Promise<ImproveView> => {
  const [stored, sessions] = await Promise.all([readStored(), sessionsWithNotes()])
  return {
    notes: notesOf(sessions),
    handled: stored.handled,
    messages: stored.messages,
    lastReviewAt: stored.lastReviewAt,
    running: currentRun(IMPROVE_KEY)?.status === 'running',
  }
}

const REPO_DIR = process.cwd()

const onThisMac = (stored: Stored): Stored => (stored.where === 'mac' ? stored : { ...stored, where: 'mac', sessionId: null, cwd: REPO_DIR, started: false })

const readText = (...segments: string[]) => readFile(path.resolve(process.cwd(), ...segments), 'utf8').catch(() => '')

const withoutHandled = (sessions: { pr: string; state: ReviewState }[], handled: Readonly<Record<string, string>>) =>
  sessions
    .map(({ pr, state }) => ({ pr, state: { ...state, toolNotes: (state.toolNotes ?? []).filter((note) => handled[noteKey({ pr, id: note.id })] === undefined) } }))
    .filter(({ state }) => state.toolNotes.length > 0)

const reviewPrompt = async (again: boolean, handled: Readonly<Record<string, string>>): Promise<{ prompt: string; noteCount: number; prCount: number }> => {
  const sessions = withoutHandled(await sessionsWithNotes(), handled)
  const orderLog = (((await readJson(path.join(DATA_DIR, 'order-log.json'))) as { entries?: OrderEntry[] } | null)?.entries ?? []) as OrderEntry[]
  const [readme, order, typesFirst, reply] = await Promise.all([
    readText('README.md'),
    rulesText().catch(() => ''),
    typesFirstText().catch(() => ''),
    readText('skills', 'review-reply', 'SKILL.md'),
  ])
  const noteCount = notesOf(sessions).length
  return {
    noteCount,
    prCount: sessions.length,
    prompt: improvePrompt({
      again,
      noteCount,
      readme,
      reports: sessions.map(({ pr, state }) => feedbackReport(pr, state, orderLog)),
      skills: [
        { name: 'skills/review-order/SKILL.md', text: order },
        { name: 'skills/review-order/types-first.md', text: typesFirst },
        { name: 'skills/review-reply/SKILL.md', text: reply },
      ],
    }),
  }
}

export const runImprove = async (body: Record<string, unknown>): Promise<ImproveView> => {
  if (currentRun(IMPROVE_KEY)?.status === 'running') throw new HttpError(409, 'Claude is already working on this')
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, MAX_TEXT) : ''
  const before = onThisMac(await readStored())
  const earlier = before.messages
  if (text && !before.started && earlier.length === 0) throw new HttpError(400, 'Let Claude read the notes first; your questions go on in that conversation.')
  const review = text ? null : await reviewPrompt(before.started, before.handled)
  if (review && review.noteCount === 0) throw new HttpError(400, 'There are no new tool notes. Write one under a step while reviewing; notes in History are not sent again.')
  const cwd = REPO_DIR
  const prompt = review ? review.prompt : before.started ? text : handOver(earlier, text)
  const sessionId = before.sessionId ?? randomUUID()
  const startedAt = new Date().toISOString()
  const shown = review
    ? `Read my notes about this app: ${review.noteCount} note${review.noteCount === 1 ? '' : 's'} from ${review.prCount} PR${review.prCount === 1 ? '' : 's'}.`
    : text
  await change((stored) => ({ ...onThisMac(stored), cwd, sessionId, messages: [...stored.messages, { role: 'me', text: shown, at: startedAt }] }))
  startRun(IMPROVE_KEY, { kind: 'improve', prompt, path: cwd, sessionId, resume: before.started, local: true }, (status, result) => {
    void change((stored) => ({
      ...stored,
      started: stored.started || status === 'done',
      lastReviewAt: review && status === 'done' ? startedAt : stored.lastReviewAt,
      messages: [...stored.messages, { role: 'claude', text: result || 'No answer.', at: new Date().toISOString(), failed: status === 'error' || undefined }],
    }))
  })
  return loadImprove()
}

export const stopImprove = async (): Promise<ImproveView> => {
  stopRun(IMPROVE_KEY, { local: true })
  return loadImprove()
}

export const resetImprove = async (): Promise<ImproveView> => {
  if (currentRun(IMPROVE_KEY)?.status === 'running') throw new HttpError(409, 'Stop the running review first')
  await change((stored) => ({ ...EMPTY, where: 'mac', cwd: REPO_DIR, lastReviewAt: stored.lastReviewAt, handled: stored.handled }))
  return loadImprove()
}

export const markImproveNotes = async (body: Record<string, unknown>): Promise<ImproveView> => {
  const keys = Array.isArray(body.keys) ? body.keys.filter((key): key is string => typeof key === 'string' && NOTE_KEY.test(key)).slice(0, MAX_KEYS) : []
  const toHistory = body.handled !== false
  const at = new Date().toISOString()
  await change((stored) => {
    const chosen = new Set(keys)
    const kept = Object.entries(stored.handled).filter(([key]) => toHistory || !chosen.has(key))
    const added = toHistory ? keys.filter((key) => stored.handled[key] === undefined).map((key) => [key, at] as const) : []
    return { ...stored, handled: Object.fromEntries([...kept, ...added]) }
  })
  return loadImprove()
}

export const improveSession = async (): Promise<{ sessionId: string; cwd: string; local: true } | null> => {
  const stored = await readStored()
  return stored.sessionId && stored.cwd && stored.started ? { sessionId: stored.sessionId, cwd: stored.cwd, local: true } : null
}
