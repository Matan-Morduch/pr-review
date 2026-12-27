import { DOC_FILE, type Anchor } from './planBlocks'
import { PART_LABEL, type PartState, type ReviewPart } from './planReview'
import { ownerName } from '../lib/owner'

export interface PlanMessage {
  id: string
  role: 'me' | 'claude'
  kind: 'question' | 'answer' | 'comment'
  text: string
  at: string
  // An answer still on its way: the id of the side question that brings it.
  side?: string
  failed?: boolean
  // A comment: null while it is a draft.
  sentAt?: string | null
  // It waited in the lead's queue, so the first reply after it belongs to the run before.
  queued?: boolean
  from?: string
}

export interface PlanThread {
  id: string
  part: ReviewPart
  anchor: Anchor
  at: string
  messages: PlanMessage[]
  resolvedAt: string | null
}

export interface WorkFacts {
  running: boolean
  queued: readonly { text: string; at: string }[]
  messages: readonly { role: 'me' | 'claude'; text: string; at: string }[]
}

export type ThreadState = 'question' | 'answering' | 'draft' | 'queued' | 'working' | 'sent' | 'addressed' | 'resolved'

const REVIEWS = 'reviews the plan before the build and leaves'
export const REVIEW_OPENING = () => `${ownerName()} ${REVIEWS}`
// A review that waits was written with the name of that time.
const REVIEW_SENT = new RegExp(`^.{1,80} ${REVIEWS}`)

export const MAX_THREADS = 200
const MAX_MESSAGES = 40
export const MAX_TEXT = 4000

const isComment = (message: PlanMessage) => message.kind === 'comment'
const isDraft = (message: PlanMessage) => isComment(message) && !message.sentAt

const findThread = (threads: readonly PlanThread[], id: string): PlanThread => {
  const thread = threads.find((candidate) => candidate.id === id)
  if (!thread) throw new Error('This thread is gone')
  return thread
}
const replace = (threads: readonly PlanThread[], id: string, change: (thread: PlanThread) => PlanThread | null): PlanThread[] =>
  threads.flatMap((thread) => {
    if (thread.id !== id) return [thread]
    const next = change(thread)
    return next ? [next] : []
  })

export const addThread = (threads: readonly PlanThread[], thread: { id: string; part: ReviewPart; anchor: Anchor; at: string }): PlanThread[] => {
  if (threads.length >= MAX_THREADS) throw new Error(`A plan review holds ${MAX_THREADS} threads at most. Resolve or delete some first.`)
  return [...threads, { ...thread, messages: [], resolvedAt: null }]
}

export const addMessage = (threads: readonly PlanThread[], id: string, message: PlanMessage): PlanThread[] => {
  findThread(threads, id)
  return replace(threads, id, (thread) => {
    if (thread.messages.length >= MAX_MESSAGES) throw new Error('This thread is full. Start a new one on the row.')
    return { ...thread, messages: [...thread.messages, { ...message, text: message.text.slice(0, MAX_TEXT) }] }
  })
}

export const keepAnswer = (threads: readonly PlanThread[], side: string, text: string, failed: boolean, at: string): PlanThread[] =>
  threads.map((thread) =>
    thread.messages.some((message) => message.side === side)
      ? { ...thread, messages: thread.messages.map((message) => (message.side === side ? { ...message, side: undefined, text: text.slice(0, MAX_TEXT * 4), at, ...(failed ? { failed: true } : {}) } : message)) }
      : thread,
  )

const draftOf = (threads: readonly PlanThread[], id: string, messageId: string): PlanMessage => {
  const message = findThread(threads, id).messages.find((candidate) => candidate.id === messageId)
  if (!message || !isComment(message)) throw new Error('This comment is gone')
  if (message.sentAt) throw new Error('This comment was already sent to Claude')
  return message
}

export const editDraft = (threads: readonly PlanThread[], id: string, messageId: string, text: string): PlanThread[] => {
  draftOf(threads, id, messageId)
  return replace(threads, id, (thread) => ({ ...thread, messages: thread.messages.map((message) => (message.id === messageId ? { ...message, text: text.slice(0, MAX_TEXT) } : message)) }))
}

export const deleteDraft = (threads: readonly PlanThread[], id: string, messageId: string): PlanThread[] => {
  draftOf(threads, id, messageId)
  return replace(threads, id, (thread) => {
    const messages = thread.messages.filter((message) => message.id !== messageId)
    return messages.length > 0 ? { ...thread, messages } : null
  })
}

export const dropThread = (threads: readonly PlanThread[], id: string): PlanThread[] => {
  const thread = findThread(threads, id)
  if (thread.messages.some((message) => isComment(message) && message.sentAt)) throw new Error('A comment of this thread was sent to Claude. Resolve it instead.')
  if (thread.messages.some((message) => message.side)) throw new Error('Claude is still answering here. Wait for the answer first.')
  return threads.filter((candidate) => candidate.id !== id)
}

export const toComment = (threads: readonly PlanThread[], id: string, answerId: string, newId: string, at: string): PlanThread[] => {
  const answer = findThread(threads, id).messages.find((message) => message.id === answerId)
  if (!answer || answer.kind !== 'answer' || answer.side || answer.failed || !answer.text.trim()) throw new Error('There is no answer to turn into a comment yet')
  return addMessage(threads, id, { id: newId, role: 'me', kind: 'comment', text: answer.text.trim(), at, sentAt: null, from: answerId })
}

export const markSent = (threads: readonly PlanThread[], ids: readonly string[], at: string, queued: boolean): PlanThread[] => {
  const sent = new Set(ids)
  return threads.map((thread) => (thread.messages.some((message) => sent.has(message.id)) ? { ...thread, resolvedAt: null, messages: thread.messages.map((message) => (sent.has(message.id) && isDraft(message) ? { ...message, sentAt: at, ...(queued ? { queued: true } : {}) } : message)) } : thread))
}

export const resolve = (threads: readonly PlanThread[], id: string, at: string): PlanThread[] => replace(threads, id, (thread) => ({ ...thread, resolvedAt: at }))
export const reopen = (threads: readonly PlanThread[], id: string): PlanThread[] => replace(threads, id, (thread) => ({ ...thread, resolvedAt: null }))

export interface Draft {
  thread: PlanThread
  message: PlanMessage
}

export const draftsOf = (threads: readonly PlanThread[], part?: ReviewPart): Draft[] =>
  threads.filter((thread) => !part || thread.part === part).flatMap((thread) => thread.messages.filter(isDraft).map((message) => ({ thread, message })))

const lastSent = (thread: PlanThread): PlanMessage | undefined =>
  thread.messages.filter((message) => isComment(message) && message.sentAt).sort((left, right) => (left.sentAt ?? '').localeCompare(right.sentAt ?? '')).at(-1)

export const leadReply = (thread: PlanThread, facts: WorkFacts): WorkFacts['messages'][number] | null => {
  const last = lastSent(thread)
  if (!last?.sentAt) return null
  const replies = facts.messages.filter((message) => message.role === 'claude' && message.at > (last.sentAt ?? ''))
  return replies[last.queued ? 1 : 0] ?? null
}

export const threadState = (thread: PlanThread, facts: WorkFacts): ThreadState => {
  if (thread.resolvedAt) return 'resolved'
  if (thread.messages.some(isDraft)) return 'draft'
  const last = lastSent(thread)
  if (!last?.sentAt) return thread.messages.some((message) => message.side) ? 'answering' : 'question'
  const sentAt = last.sentAt
  if (facts.queued.some((message) => message.at >= sentAt && REVIEW_SENT.test(message.text))) return 'queued'
  if (leadReply(thread, facts)) return 'addressed'
  if (facts.running) return 'working'
  return facts.messages.some((message) => message.role === 'claude' && message.at > sentAt) ? 'addressed' : 'sent'
}

export const STATE_LABEL: Record<ThreadState, string> = {
  question: 'Question',
  answering: 'Claude is answering',
  draft: 'Not sent yet',
  queued: 'Sent · waits for Claude',
  working: 'Sent · Claude is working on it',
  sent: 'Sent',
  addressed: 'Claude answered',
  resolved: 'Resolved',
}
export const STATE_TONE: Record<ThreadState, string> = { question: 'running', answering: 'running', draft: 'pending', queued: 'pending', working: 'running', sent: 'pending', addressed: 'done', resolved: 'quiet' }

const hasComments = (thread: PlanThread) => thread.messages.some(isComment)
export const isOpen = (thread: PlanThread) => !thread.resolvedAt && hasComments(thread)

export interface PartCounts {
  open: number
  drafts: number
  questions: number
}

export const partCounts = (threads: readonly PlanThread[], part: ReviewPart, _facts?: WorkFacts): PartCounts => {
  const mine = threads.filter((thread) => thread.part === part)
  return { open: mine.filter(isOpen).length, drafts: draftsOf(mine).length, questions: mine.filter((thread) => !hasComments(thread)).length }
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

export const railLabel = (state: PartState, counts: PartCounts): string => {
  if (state === 'changed') return 'Changed since you looked'
  if (state === 'good') return counts.open > 0 ? `Looks good · ${counts.open} open` : 'Looks good'
  if (counts.open > 0) return plural(counts.open, 'open thread')
  return state === 'asked' ? 'Sent to Claude' : 'To read'
}

// Asking costs one click and still catches a slip; blocking would make you resolve each one the lead already fixed.
export const markWarning = (threads: readonly PlanThread[], part: ReviewPart): string | null => {
  const { open, drafts } = partCounts(threads, part)
  if (open === 0) return null
  return `${plural(open, 'open thread')} here${drafts > 0 ? `, ${drafts} not sent yet` : ''}. Mark it anyway? ${open === 1 ? 'It stays' : 'They stay'} open.`
}

export const approveProblem = (threads: readonly PlanThread[]): string | null => {
  const drafts = draftsOf(threads).length
  return drafts > 0 ? `Send or delete the ${plural(drafts, 'comment')} you have not sent first.` : null
}

const where = (thread: PlanThread, specDir: string | null): string => {
  const { doc, quote } = thread.anchor
  if (doc === 'design') return `the board "${quote}" (read-only: change the spec where it should follow the design differently)`
  if (doc === 'slices') return 'the slices'
  return specDir ? `${specDir}/${DOC_FILE[doc]}` : DOC_FILE[doc]
}
const quoted = (text: string, indent: string) =>
  text
    .split('\n')
    .map((line) => `${indent}${line}`)
    .join('\n')

const MAX_MESSAGE = 18_000

export const reviewMessage = (drafts: readonly Draft[], specDir: string | null): string => {
  const items = drafts.map(({ thread, message }, at) => {
    const head = `${at + 1}. ${PART_LABEL[thread.part]}, ${where(thread, specDir)}`
    const row = thread.anchor.doc === 'design' ? ':' : `, on this row:\n   > ${thread.anchor.quote.slice(0, 400)}`
    return `${head}${row}\n${quoted(message.text.trim(), '   ')}`
  })
  return [
    `${REVIEW_OPENING()} ${plural(drafts.length, 'comment')}, each on a row of a document. Change the documents so they follow each comment, keep the other documents consistent with them, and say in a few lines what you changed for each, by number. If the slices change, answer with the whole new slices list.`,
    '',
    items.join('\n\n'),
  ]
    .join('\n')
    .slice(0, MAX_MESSAGE)
}

export const threadPrompt = (thread: PlanThread, question: string, specDir: string | null): string => {
  const earlier: string[] = []
  for (const message of thread.messages) {
    if (message.kind === 'question') earlier.push(`${ownerName()} asked: ${message.text}`)
    else if (message.kind === 'answer' && !message.side && !message.failed) earlier.push(`You answered: ${message.text.slice(0, 3000)}`)
    else if (message.kind === 'comment') earlier.push(`Review comment from ${ownerName()}: ${message.text}`)
  }
  const row = thread.anchor.doc === 'design' ? '' : `\n\n> ${thread.anchor.quote}`
  return [
    `${ownerName()} reviews the plan before the build and asks about one row of the ${PART_LABEL[thread.part].toLowerCase()} part, in ${where(thread, specDir)}:${row}`,
    ...(earlier.length > 0 ? ['', 'Earlier in this thread:', earlier.join('\n')] : []),
    '',
    `The question: ${question}`,
    '',
    'Answer from what you know of this work: the ticket, the spec, the plan and tasks, the design boards and the code. This is a question, not a change request: do not change spec.md, plan.md, tasks.md, work-split.md or any other file.',
  ].join('\n')
}
