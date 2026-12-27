import type { DeskCandidate } from './desk'
import { parseJobResult } from './jobs'
import { ownerFullName, ownerName } from '../lib/owner'

export type WaitState = 'waiting' | 'answered' | 'timeout'

export interface WaitReply {
  who: string
  at: string
  text: string
  label: string
}

export interface Wait {
  ticket: string
  reason: string
  thread: string | null
  since: string
  until: string
  state: WaitState
  checkedAt: string | null
  reply: WaitReply | null
  ping: string | null
  pingSentAt: string | null
  onTicket?: boolean
  // Questions posted together: the wait ends when each has a reply, or when somebody asks something back.
  questions?: { question: string; thread: string; reply: WaitReply | null }[]
}

export interface ThreadCheck {
  thread: string
  replies: WaitReply[]
}

const DAY_MS = 24 * 60 * 60 * 1000
const TICKET = /^[A-Z][A-Z0-9]*-\d+$/
const SLACK_THREAD = /^https:\/\/[a-z0-9-]+\.slack\.com\/archives\/[A-Z0-9]+\/p\d+/
export const DEFAULT_WAIT_DAYS = 7
export const WAIT_CHECK_MS = 30 * 60_000

export class WaitError extends Error {}

export const newWait = (ticket: string, reason: string, thread: string, days: number, now: Date, onTicket = false): Wait => {
  const id = ticket.trim().toUpperCase()
  if (!TICKET.test(id)) throw new WaitError('Which ticket?')
  const link = thread.trim()
  if (link && !SLACK_THREAD.test(link)) throw new WaitError('Paste the Slack thread link where support will answer, or leave it empty')
  const span = Number.isInteger(days) && days > 0 && days <= 60 ? days : DEFAULT_WAIT_DAYS
  return {
    ticket: id,
    reason: reason.trim().slice(0, 200) || 'An answer from support',
    thread: link || null,
    since: now.toISOString(),
    until: new Date(now.getTime() + span * DAY_MS).toISOString(),
    state: 'waiting',
    checkedAt: null,
    reply: null,
    ping: null,
    pingSentAt: null,
    onTicket,
  }
}

export const waitAgain = (wait: Wait, days: number, now: Date): Wait => ({ ...wait, state: 'waiting', until: new Date(now.getTime() + (days > 0 ? days : DEFAULT_WAIT_DAYS) * DAY_MS).toISOString(), reply: null, ping: null })

export const stopWaiting = (waits: Wait[], ticket: string): Wait[] => waits.filter((wait) => wait.ticket !== ticket)

const MAX_QUESTIONS = 20
export const questionsWait = (before: Wait | null, ticket: string, asked: readonly { question: string; thread: string }[], now: Date): Wait => {
  const fresh = asked.filter(({ thread }) => SLACK_THREAD.test(thread)).map((entry) => ({ ...entry, reply: null }))
  const open = before?.state === 'waiting' ? before : null
  const questions = [...(open?.questions ?? []), ...fresh].slice(-MAX_QUESTIONS)
  const reason = `Product answers ${questions.length} question${questions.length === 1 ? '' : 's'}`
  // What you waited for already stays the reason and keeps its own thread.
  return { ...(open ?? newWait(ticket, reason, fresh[0]?.thread ?? '', DEFAULT_WAIT_DAYS, now)), ...(open && !open.questions ? {} : { reason }), questions }
}

const threadsOf = (wait: Wait): string[] => [...new Set([...(wait.thread && !wait.questions?.some((entry) => entry.thread === wait.thread) ? [wait.thread] : []), ...(wait.questions ?? []).filter((entry) => !entry.reply).map((entry) => entry.thread)])]

const mentions = (text: string, ticket: string) => new RegExp(`(^|[^A-Z0-9-])${ticket}(?![0-9])`).test(text)

export const hiddenByWait = (waits: readonly Wait[], candidate: Pick<DeskCandidate, 'project' | 'code' | 'title'>): boolean =>
  waits.some((wait) => wait.state === 'waiting' && (candidate.project === wait.ticket || candidate.code === wait.ticket || mentions(candidate.title, wait.ticket)))

export const pingDraft = (wait: Pick<Wait, 'reason'>): string =>
  `Hi, a friendly ping on this one: we are waiting for your OK to go on (${wait.reason}). Could you take a look when you have a moment? Thanks!`

export const dueWaits = (waits: readonly Wait[], now: Date): Wait[] =>
  waits.filter((wait) => wait.state === 'waiting' && Date.parse(wait.until) <= now.getTime()).map((wait) => ({ ...wait, state: 'timeout' as const, ping: pingDraft(wait) }))

export const checkPrompt = (waits: readonly Wait[]): string => {
  const watched = waits.filter((wait) => wait.state === 'waiting').flatMap((wait) => threadsOf(wait).map((thread) => ({ thread, since: wait.since })))
  if (watched.length === 0) return ''
  return [
    'Read only: change nothing, post nothing, add no reaction.',
    `With your Slack tools, read each thread below and list the replies posted after the given time that were not written by ${ownerName()}${ownerFullName() === ownerName() ? '' : ` (${ownerFullName()})`}. For each reply give who wrote it, when (ISO time), its text (up to 500 characters) and a label: approved (they say yes or go ahead), question (they ask something back), declined (they say no or not yet), or other.`,
    ...watched.map((wait) => `- ${wait.thread} (replies after ${wait.since})`),
    'End your answer with one line of JSON and nothing after it, in exactly this shape:',
    '{"threads": [{"thread": "the link as given", "replies": [{"who": "", "at": "", "text": "", "label": "approved"}]}]}',
  ].join('\n')
}

const str = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

export const parseCheck = (answer: string): ThreadCheck[] => {
  const threads = parseJobResult(answer)?.threads
  if (!Array.isArray(threads)) return []
  return threads
    .filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null)
    .map((entry) => ({
      thread: str(entry.thread, 400),
      replies: (Array.isArray(entry.replies) ? entry.replies : [])
        .filter((reply): reply is Record<string, unknown> => typeof reply === 'object' && reply !== null)
        .map((reply) => ({ who: str(reply.who, 120), at: str(reply.at, 40), text: str(reply.text, 500), label: str(reply.label, 20) || 'other' }))
        .filter((reply) => reply.text && Number.isFinite(Date.parse(reply.at))),
    }))
}

const wakeOn = (wait: Wait, replies: readonly WaitReply[], now: Date): Wait => {
  const fresh = replies.filter((reply) => Date.parse(reply.at) > Date.parse(wait.since)).sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
  return fresh.length > 0 ? { ...wait, state: 'answered', reply: fresh[0], checkedAt: now.toISOString() } : { ...wait, checkedAt: now.toISOString() }
}

const answerQuestions = (wait: Wait, checks: readonly ThreadCheck[], now: Date): Wait => {
  const newest = (thread: string) => wakeOn({ ...wait, reply: null }, checks.find((check) => check.thread === thread)?.replies ?? [], now).reply
  const questions = (wait.questions ?? []).map((entry) => ({ ...entry, reply: newest(entry.thread) ?? entry.reply }))
  const replies = questions.flatMap((entry) => (entry.reply ? [entry.reply] : [])).sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
  const own = wait.thread && !questions.some((entry) => entry.thread === wait.thread) ? newest(wait.thread) : null
  const over = own !== null || questions.every((entry) => entry.reply !== null) || replies.some((reply) => reply.label === 'question')
  return { ...wait, questions, checkedAt: now.toISOString(), ...(over ? { state: 'answered' as const, reply: own ?? replies[0] ?? null } : {}) }
}

export const applyCheck = (waits: readonly Wait[], checks: readonly ThreadCheck[], now: Date): Wait[] =>
  waits.map((wait) => (wait.state === 'waiting' && wait.questions ? answerQuestions(wait, checks, now) : wait.state === 'waiting' && wait.thread ? wakeOn(wait, checks.find((check) => check.thread === wait.thread)?.replies ?? [], now) : wait))

export const applyComments = (waits: readonly Wait[], ticket: string, comments: readonly { who: string; at: string; text: string }[], now: Date): Wait[] =>
  waits.map((wait) => (wait.state === 'waiting' && wait.onTicket && wait.ticket === ticket ? wakeOn(wait, comments.map((comment) => ({ ...comment, text: comment.text.slice(0, 500), label: 'comment' })), now) : wait))

export const pingPrompt = (thread: string, text: string): string =>
  [
    `${ownerName()} approved this reply in the app. Post exactly this text, once, as a reply in the Slack thread below, with your Slack tool, as ${ownerName()}. Change nothing else.`,
    `Thread: ${thread}`,
    `Text:\n${text}`,
    'End your answer with one line of JSON and nothing after it: {"posted": "the link of the reply"}',
  ].join('\n')

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

const daysSince = (iso: string, now: Date) => {
  const days = Math.floor((now.getTime() - Date.parse(iso)) / DAY_MS)
  return days <= 0 ? 'today' : days === 1 ? '1 day' : `${days} days`
}

export const waitNote = (wait: Wait, now: Date): string =>
  wait.state === 'answered' && wait.reply
    ? `${wait.reply.who} ${wait.reply.label === 'comment' ? 'commented' : `answered${wait.reply.label !== 'other' ? ` (${wait.reply.label})` : ''}`}: ${wait.reply.text}`
    : wait.state === 'timeout'
      ? `${Math.round((Date.parse(wait.until) - Date.parse(wait.since)) / DAY_MS)} days without an answer: send a reminder`
      : `${wait.reason} · ${daysSince(wait.since, now)}, comes back on ${[wait.thread ? 'a reply' : '', wait.onTicket ? `a comment on ${wait.ticket}` : ''].filter(Boolean).join(', ')}${wait.thread || wait.onTicket ? ' or ' : ''}${shortDate(wait.until)}`

export const waitCandidates = (waits: readonly Wait[], now: Date): DeskCandidate[] =>
  waits.filter((wait) => wait.state !== 'waiting').map((wait) => ({
    key: `wait:${wait.ticket}`,
    kind: 'wait',
    project: wait.ticket,
    code: 'Waiting',
    title: wait.reason,
    href: `?project=${wait.ticket}`,
    state: 'you',
    note: waitNote(wait, now),
    at: wait.state === 'answered' ? (wait.reply?.at ?? wait.until) : wait.state === 'timeout' ? wait.until : wait.since,
  }))
