import { randomUUID } from 'node:crypto'
import { type Anchor, blocksOfPart, DOCS_OF, rowPrints } from '../src/work/planBlocks.ts'
import { approvePlan, askPart, markPart, openReview, PART_LABEL, planReview, refreshedPrints, REVIEW_PARTS, type ReviewPart } from '../src/work/planReview.ts'
import {
  addMessage,
  addThread,
  approveProblem,
  deleteDraft,
  draftsOf,
  dropThread,
  editDraft,
  keepAnswer,
  markSent,
  MAX_TEXT,
  type PlanThread,
  reopen,
  resolve,
  reviewMessage,
  threadPrompt,
  toComment,
} from '../src/work/planThreads.ts'
import type { WorkItem } from '../src/work/work.ts'
import { askOnTheSide, onWorkSideAnswer, sideEntries } from './btw.ts'
import { buildSlices } from './nextSlices.ts'
import { HttpError } from './store.ts'
import { change, loadWork, readSpecFiles, runStep, whileBuildStarts, withFreshPrints } from './work.ts'

const ABOUT = 'plan:'

const partOf = (value: unknown): ReviewPart => {
  if (typeof value !== 'string' || !(REVIEW_PARTS as readonly string[]).includes(value)) throw new HttpError(400, 'Name a part of the plan: spec, design, tasks or split')
  return value as ReviewPart
}

const guarded = <T>(work: () => T): T => {
  try {
    return work()
  } catch (error) {
    throw new HttpError(409, error instanceof Error ? error.message : String(error))
  }
}

const textOf = (value: unknown, empty: string): string => {
  const text = typeof value === 'string' ? value.trim().slice(0, MAX_TEXT) : ''
  if (!text) throw new HttpError(400, empty)
  return text
}
const idOf = (value: unknown, what: string): string => {
  if (typeof value !== 'string' || !/^[\w-]{1,64}$/.test(value)) throw new HttpError(400, `Which ${what}?`)
  return value
}
const count = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 100_000 ? value : 0)

const anchorOf = (value: unknown, part: ReviewPart): Anchor => {
  const raw = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const doc = DOCS_OF[part].find((name) => name === raw.doc)
  if (!doc || typeof raw.print !== 'string' || !/^[0-9a-f]{16}$/.test(raw.print) || typeof raw.quote !== 'string') throw new HttpError(400, 'Which row of the plan?')
  return { doc, print: raw.print, quote: raw.quote.trim().slice(0, 600), index: count(raw.index), copy: count(raw.copy) }
}

const threadsOf = (item: Pick<WorkItem, 'planThreads'>): PlanThread[] => item.planThreads ?? []
const newId = (prefix: string) => `${prefix}-${randomUUID().slice(0, 12)}`

const changeThreads = (id: string, apply: (threads: PlanThread[], item: WorkItem) => PlanThread[]) => change(id, (current) => ({ ...current, planThreads: guarded(() => apply(threadsOf(current), current)) }))

// An answer whose run was lost to a restart never arrives: say so, so the thread can go on.
const settleLost = async (item: WorkItem) => {
  const waiting = threadsOf(item).flatMap((thread) => thread.messages.flatMap((message) => (message.side ? [message.side] : [])))
  if (waiting.length === 0) return
  const entries = await sideEntries({ kind: 'work', id: item.id })
  const lost = waiting.filter((side) => {
    const entry = entries.find((candidate) => candidate.id === side)
    return !entry || entry.status === 'error'
  })
  if (lost.length === 0) return
  const at = new Date().toISOString()
  await changeThreads(item.id, (threads) => lost.reduce((current, side) => keepAnswer(current, side, entries.find((entry) => entry.id === side)?.answer || 'The answer never came back. Ask again.', true, at), threads))
}

onWorkSideAnswer(async ({ id, side, about, text, failed }) => {
  if (!about.startsWith(ABOUT)) return
  await change(id, (current) => ({ ...current, planThreads: keepAnswer(threadsOf(current), side, text, failed, new Date().toISOString()) }))
})

// The thread a message goes to: the one named, or a new one on the row.
const threadFor = async (item: WorkItem, body: Record<string, unknown>, at: string): Promise<{ id: string; part: ReviewPart }> => {
  if (body.thread !== undefined) {
    const id = idOf(body.thread, 'thread')
    const thread = threadsOf(item).find((candidate) => candidate.id === id)
    if (!thread) throw new HttpError(404, 'This thread is gone')
    return { id, part: thread.part }
  }
  const part = partOf(body.part)
  const anchor = anchorOf(body.anchor, part)
  const id = newId('t')
  await changeThreads(item.id, (threads) => addThread(threads, { id, part, anchor, at }))
  return { id, part }
}

const askAbout = async (item: WorkItem, body: Record<string, unknown>, at: string) => {
  const text = textOf(body.text, 'Write a question first')
  const { id } = await threadFor(item, body, at)
  const side = randomUUID()
  const question = newId('m')
  const saved = await changeThreads(item.id, (threads) =>
    addMessage(addMessage(threads, id, { id: question, role: 'me', kind: 'question', text, at }), id, { id: `${question}-a`, role: 'claude', kind: 'answer', text: '', at, side }),
  )
  const thread = threadsOf(saved).find((candidate) => candidate.id === id)
  if (!thread) return { ok: true, thread: id }
  const before = { ...thread, messages: thread.messages.filter((message) => message.id !== question && message.side !== side) }
  try {
    await askOnTheSide({ kind: 'work', id: item.id }, text, { id: side, about: `${ABOUT}${id}`, prompt: threadPrompt(before, text, item.specDir) })
  } catch (error) {
    await changeThreads(item.id, (threads) => keepAnswer(threads, side, error instanceof Error ? error.message : String(error), true, new Date().toISOString()))
  }
  return { ok: true, thread: id }
}

const sendReview = async (item: Awaited<ReturnType<typeof loadWork>>, body: Record<string, unknown>, at: string) => {
  const part = body.part === undefined ? undefined : partOf(body.part)
  const drafts = draftsOf(threadsOf(item), part)
  if (drafts.length === 0) throw new HttpError(400, part ? `No comment on the ${PART_LABEL[part].toLowerCase()} waits to be sent` : 'No comment waits to be sent')
  const queued = item.running
  const files = await readSpecFiles(item)
  await runStep(item.id, { step: 'ask', text: reviewMessage(drafts, item.specDir), queue: true })
  const ids = drafts.map((draft) => draft.message.id)
  const parts = [...new Set(drafts.map((draft) => draft.thread.part))]
  await change(item.id, (current) => {
    const sent = { ...refreshedPrints(current, files, at), planThreads: markSent(threadsOf(current), ids, at, queued) }
    return parts.reduce((next, name) => askPart(next, name, `${drafts.filter((draft) => draft.thread.part === name).length} comments`, at, rowPrints(blocksOfPart(name, files, next))), sent)
  })
  return { ok: true, sent: ids.length }
}

export const changePlanReview = async (body: Record<string, unknown>) => {
  const item = await loadWork(typeof body.id === 'string' ? body.id : '')
  const at = new Date().toISOString()
  const state = planReview(item).state
  if (state === 'none') throw new HttpError(409, 'There is no plan with parts to review yet')
  if (body.do === 'open') {
    if (state !== 'launched') return { ok: true }
    await change(item.id, (current) => openReview(current, at))
    return { ok: true }
  }
  if (state === 'launched') throw new HttpError(409, 'Open a review of this plan first')
  await settleLost(item)
  switch (body.do) {
    case 'mark': {
      const part = partOf(body.part)
      const files = await readSpecFiles(item)
      await change(item.id, (current) => {
        const fresh = refreshedPrints(current, files, at)
        return markPart(fresh, part, at, rowPrints(blocksOfPart(part, files, fresh)))
      })
      return { ok: true }
    }
    case 'ask':
      return askAbout(item, body, at)
    case 'comment': {
      const text = textOf(body.text, 'Write the comment first')
      const { id } = await threadFor(item, body, at)
      await changeThreads(item.id, (threads) => addMessage(threads, id, { id: newId('c'), role: 'me', kind: 'comment', text, at, sentAt: null }))
      return { ok: true, thread: id }
    }
    case 'edit': {
      const text = textOf(body.text, 'Write the comment first')
      await changeThreads(item.id, (threads) => editDraft(threads, idOf(body.thread, 'thread'), idOf(body.message, 'comment'), text))
      return { ok: true }
    }
    case 'delete':
      await changeThreads(item.id, (threads) => deleteDraft(threads, idOf(body.thread, 'thread'), idOf(body.message, 'comment')))
      return { ok: true }
    case 'drop':
      await changeThreads(item.id, (threads) => dropThread(threads, idOf(body.thread, 'thread')))
      return { ok: true }
    case 'to-comment':
      await changeThreads(item.id, (threads) => toComment(threads, idOf(body.thread, 'thread'), idOf(body.message, 'answer'), newId('c'), at))
      return { ok: true }
    case 'resolve':
      await changeThreads(item.id, (threads) => resolve(threads, idOf(body.thread, 'thread'), at))
      return { ok: true }
    case 'reopen':
      await changeThreads(item.id, (threads) => reopen(threads, idOf(body.thread, 'thread')))
      return { ok: true }
    case 'send':
      return sendReview(item, body, at)
    case 'approve': {
      if (item.running && !item.launch) throw new HttpError(409, 'Claude is still changing the plan. Approve it once it is done.')
      const unsent = approveProblem(threadsOf(item))
      if (unsent) throw new HttpError(409, unsent)
      const fresh = await withFreshPrints(item)
      guarded(() => approvePlan(fresh, at))
      const approve = () => change(fresh.id, (current) => guarded(() => approvePlan(current, at)))
      if (body.build !== true || fresh.launch) await approve()
      else await whileBuildStarts(fresh.id, () => approve().then(() => buildSlices({ id: fresh.id })))
      return { ok: true }
    }
    default:
      throw new HttpError(400, 'Say what to do: open, mark, ask, comment, send or approve')
  }
}
