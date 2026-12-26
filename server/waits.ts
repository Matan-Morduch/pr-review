import { unlessPaused } from './autopilot.ts'
import { registerTimer } from './timers.ts'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { currentRun, type OnFinish, startRun } from './claude.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { onQuestionsPosted } from './jobs.ts'
import { slackRunPlace } from './work.ts'
import { commentsByOthers } from './hub.ts'
import { applyCheck, applyComments, checkPrompt, DEFAULT_WAIT_DAYS, dueWaits, newWait, parseCheck, pingPrompt, questionsWait, stopWaiting, type Wait, WAIT_CHECK_MS, waitAgain, WaitError } from '../src/hub/waits.ts'
import { parseJobResult } from '../src/hub/jobs.ts'

const FILE = path.join(DATA_DIR, 'waits.json')
const CHECK_KEY = 'waits:check'
const pingKey = (ticket: string) => `waits:ping:${ticket}`
const TICKET = /^[A-Z][A-Z0-9]*-\d+$/

interface Stored {
  waits: Wait[]
  checkedAt: string | null
  error: string | null
}

const read = async (): Promise<Stored> => ({ waits: [], checkedAt: null, error: null, ...(((await readJson(FILE)) as Partial<Stored> | null) ?? {}) })

let queue: Promise<unknown> = Promise.resolve()
const change = (apply: (before: Stored) => Stored): Promise<Stored> => {
  const next = queue.then(async () => {
    const after = apply(await read())
    await writeJson(FILE, after)
    return after
  })
  queue = next.catch(() => undefined)
  return next
}

const requireTicket = (value: unknown): string => {
  const ticket = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (!TICKET.test(ticket)) throw new HttpError(400, 'Which ticket?')
  return ticket
}

const days = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) ? value : DEFAULT_WAIT_DAYS)

export const listWaits = async () => {
  const stored = await read()
  return { ...stored, checking: currentRun(CHECK_KEY)?.status === 'running' }
}

export const startWaiting = async (body: Record<string, unknown>) => {
  try {
    const wait = newWait(requireTicket(body.ticket), typeof body.reason === 'string' ? body.reason : '', typeof body.thread === 'string' ? body.thread : '', days(body.days), new Date(), body.onTicket === true)
    await change((before) => ({ ...before, waits: [...stopWaiting(before.waits, wait.ticket), wait] }))
  } catch (error) {
    if (error instanceof WaitError) throw new HttpError(400, error.message)
    throw error
  }
  return listWaits()
}

onQuestionsPosted(async (ticket, asked) => {
  if (asked.length === 0) return
  await change((before) => {
    const known = before.waits.find((wait) => wait.ticket === ticket) ?? null
    const wait = questionsWait(known, ticket, asked, new Date())
    return wait.thread || wait.questions?.length ? { ...before, waits: [...stopWaiting(before.waits, ticket), wait] } : before
  })
})

export const endWait = async (body: Record<string, unknown>) => {
  const ticket = requireTicket(body.ticket)
  await change((before) => ({ ...before, waits: stopWaiting(before.waits, ticket) }))
  return listWaits()
}

export const keepWaiting = async (body: Record<string, unknown>) => {
  const ticket = requireTicket(body.ticket)
  await change((before) => ({ ...before, waits: before.waits.map((wait) => (wait.ticket === ticket ? waitAgain(wait, days(body.days), new Date()) : wait)) }))
  return listWaits()
}

interface WaitFollowUp {
  type: 'waits'
  ping?: string
}

export const isWaitFollowUp = (value: unknown): value is WaitFollowUp => (value as WaitFollowUp | null)?.type === 'waits'

export const afterWaits =
  (followUp: WaitFollowUp): OnFinish =>
  (status, result) => {
    void (async () => {
      const now = new Date()
      if (followUp.ping) {
        const ticket = followUp.ping
        const posted = status === 'done' && typeof parseJobResult(result)?.posted === 'string'
        await change((before) => ({
          ...before,
          waits: before.waits.map((wait) => (wait.ticket === ticket ? (posted ? { ...waitAgain(wait, DEFAULT_WAIT_DAYS, now), pingSentAt: now.toISOString() } : wait) : wait)),
          error: posted ? before.error : `The reminder for ${ticket} was not posted: ${result.slice(0, 200)}`,
        }))
        return
      }
      if (status !== 'done') {
        await change((before) => ({ ...before, error: `Could not read the threads you wait for: ${result.slice(0, 200)}` }))
        return
      }
      await change((before) => ({ ...before, waits: applyCheck(before.waits, parseCheck(result), now), checkedAt: now.toISOString(), error: null }))
    })().catch((error: unknown) => console.error('[pr-review] the waits could not be updated', error))
  }

export const sendPing = async (body: Record<string, unknown>) => {
  const ticket = requireTicket(body.ticket)
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : ''
  if (!text) throw new HttpError(400, 'Write the reminder first')
  const wait = (await read()).waits.find((candidate) => candidate.ticket === ticket)
  if (!wait) throw new HttpError(404, `${ticket} is not waiting`)
  if (!wait.thread) throw new HttpError(400, 'This wait has no Slack thread to post in. Copy the reminder, or change the wait and add the thread.')
  if (currentRun(pingKey(ticket))?.status === 'running') throw new HttpError(409, 'The reminder is being posted')
  const place = await slackRunPlace()
  await change((before) => ({ ...before, waits: before.waits.map((entry) => (entry.ticket === ticket ? { ...entry, ping: text } : entry)) }))
  const followUp: WaitFollowUp = { type: 'waits', ping: ticket }
  const thread = wait.thread
  startRun(pingKey(ticket), { kind: 'waits-ping', prompt: pingPrompt(thread, text), path: place.root, sessionId: randomUUID(), resume: false, host: place.host }, afterWaits(followUp), followUp)
  return listWaits()
}

export const checkWaits = async (): Promise<void> => {
  const now = new Date()
  const due = dueWaits((await read()).waits, now)
  if (due.length > 0) await change((before) => ({ ...before, waits: before.waits.map((wait) => due.find((late) => late.ticket === wait.ticket) ?? wait) }))
  for (const wait of (await read()).waits.filter((candidate) => candidate.state === 'waiting' && candidate.onTicket)) {
    const comments = await commentsByOthers(wait.ticket).catch((error: unknown) => {
      console.error(`[pr-review] the comments of ${wait.ticket} could not be read`, error)
      return null
    })
    if (comments) await change((before) => ({ ...before, waits: applyComments(before.waits, wait.ticket, comments, new Date()) }))
  }
  const prompt = checkPrompt((await read()).waits)
  if (!prompt || currentRun(CHECK_KEY)?.status === 'running') return
  const place = await slackRunPlace()
  const followUp: WaitFollowUp = { type: 'waits' }
  startRun(CHECK_KEY, { kind: 'waits-check', prompt, path: place.root, sessionId: randomUUID(), resume: false, host: place.host }, afterWaits(followUp), followUp)
}

export const activeWaits = async (): Promise<Wait[]> => (await read()).waits

registerTimer({ name: 'waits', label: 'Read the answers you wait for', everyMs: WAIT_CHECK_MS, safety: 'outward', run: unlessPaused(checkWaits) })
