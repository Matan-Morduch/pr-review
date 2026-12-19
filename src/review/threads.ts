import { toStatus } from './prompts'
import type { ReplyStatus, ReviewState, Suggestion } from './types'

export type ThreadStatus = 'pending' | 'working' | 'no-reply' | ReplyStatus

export interface ThreadMessage {
  role: 'me' | 'claude'
  text: string
  at: string
  status?: ReplyStatus
  cycle?: number
  pendingCommentId?: number
  side?: boolean
  stopped?: boolean
  suggests?: Suggestion[]
}

export interface CommentThread {
  id: number
  sectionId: string | null
  path: string | null
  lineKey: string | null
  lineLabel: string
  excerpt: string
  cycle: number
  lastCycle: number
  sent: boolean
  status: ThreadStatus
  messages: ThreadMessage[]
}

export const STATUS_LABEL: Record<ThreadStatus, string> = {
  pending: 'Pending',
  working: 'Sent · Claude is working',
  'no-reply': 'No reply',
  done: 'Done',
  partly: 'Partly done',
  'not-done': 'Not done',
  answered: 'Answered',
  question: 'Claude asks',
}

// On a merged or closed PR nobody waits for the answer any more.
export const pillOf = (status: ThreadStatus, isOver: boolean): { label: string; tone: string } => {
  if (isOver && status === 'question') return { label: 'Claude asked', tone: 'quiet' }
  if (isOver && status === 'pending') return { label: 'Never sent', tone: 'quiet' }
  return { label: STATUS_LABEL[status], tone: isOver && STATUS_TONE[status] === 'pending' ? 'quiet' : STATUS_TONE[status] }
}

export const STATUS_TONE: Record<ThreadStatus, string> = {
  pending: 'pending',
  working: 'running',
  'no-reply': 'pending',
  done: 'done',
  partly: 'pending',
  'not-done': 'error',
  answered: 'running',
  question: 'pending',
}

interface Draft extends CommentThread {
  hasPending: boolean
  isWorking: boolean
}

const statusOf = (draft: Draft): ThreadStatus => {
  if (draft.hasPending) return 'pending'
  if (draft.isWorking) return 'working'
  const replies = draft.messages.filter((message) => message.status !== undefined)
  return replies[replies.length - 1]?.status ?? 'no-reply'
}

export const buildThreads = (state: ReviewState): CommentThread[] => {
  const drafts = new Map<number, Draft>()
  for (const cycle of state.cycles) {
    for (const comment of cycle.comments) {
      const root = comment.replyTo !== undefined && drafts.has(comment.replyTo) ? comment.replyTo : comment.id
      const draft: Draft = drafts.get(root) ?? {
        id: comment.id,
        sectionId: comment.sectionId,
        path: comment.path,
        lineKey: comment.lineKey,
        lineLabel: comment.lineLabel,
        excerpt: comment.excerpt,
        cycle: cycle.number,
        lastCycle: cycle.number,
        sent: false,
        status: 'pending',
        messages: [],
        hasPending: false,
        isWorking: false,
      }
      drafts.set(root, draft)
      const isPending = cycle.sentAt === null
      draft.lastCycle = cycle.number
      draft.sent ||= !isPending
      draft.hasPending ||= isPending
      draft.isWorking ||= !isPending && cycle.finishedAt === null
      draft.messages.push({
        role: 'me',
        text: comment.text,
        at: comment.createdAt,
        ...(isPending ? { pendingCommentId: comment.id } : {}),
      })
      const reply = cycle.replies.find((candidate) => candidate.id === comment.id)
      if (reply) {
        draft.messages.push({
          role: 'claude',
          text: reply.text,
          at: cycle.finishedAt ?? comment.createdAt,
          status: toStatus(reply.status),
          cycle: cycle.number,
        })
      }
    }
  }
  return [...drafts.values()].map(({ hasPending, isWorking, ...thread }) => {
    const chat = (state.commentChats?.[String(thread.id)] ?? []).map((message) => ({ ...message }))
    const messages = [...thread.messages, ...chat]
      .map((message, position) => ({ message, position }))
      .sort((a, b) => a.message.at.localeCompare(b.message.at) || a.position - b.position)
      .map(({ message }) => message)
    return { ...thread, messages, status: statusOf({ ...thread, messages, hasPending, isWorking }) }
  })
}

export const lastReplyOf = (thread: CommentThread): ThreadMessage | null => {
  const replies = thread.messages.filter((message) => message.status !== undefined)
  return replies[replies.length - 1] ?? null
}

const pendingOf = (thread: CommentThread) => thread.messages.filter((message) => message.pendingCommentId !== undefined)

export interface ReplyRow {
  thread: CommentThread
  asked: string
  reply: ThreadMessage
  pending: ThreadMessage[]
}

const LEFT_AS_IS: ReadonlySet<ReplyStatus> = new Set(['answered', 'not-done', 'partly'])

const rowOf = (thread: CommentThread, reply: ThreadMessage): ReplyRow => {
  const before = thread.messages.slice(0, thread.messages.indexOf(reply)).filter((message) => message.role === 'me')
  return { thread, asked: before[before.length - 1]?.text ?? '', reply, pending: pendingOf(thread) }
}

export const repliesToRead = (threads: CommentThread[], lastFinishedCycle: number | null): { asks: ReplyRow[]; leftAsIs: ReplyRow[] } => {
  const asks: ReplyRow[] = []
  const leftAsIs: ReplyRow[] = []
  for (const thread of threads) {
    const reply = lastReplyOf(thread)
    if (!reply?.status) continue
    if (thread.status === 'working') continue
    if (reply.status === 'question') asks.push(rowOf(thread, reply))
    else if (LEFT_AS_IS.has(reply.status) && reply.cycle === lastFinishedCycle) leftAsIs.push(rowOf(thread, reply))
  }
  return { asks, leftAsIs }
}

export const openAsks = (state: ReviewState): number => {
  const finished = state.cycles.filter((cycle) => cycle.finishedAt !== null)
  const last = finished[finished.length - 1]?.number ?? null
  return repliesToRead(buildThreads(state), last).asks.filter((row) => row.pending.length === 0).length
}

export const transcriptOf = (thread: CommentThread): string =>
  thread.messages
    .filter((message) => message.pendingCommentId === undefined)
    .map((message) => `${message.role === 'me' ? 'Me' : 'You'}: ${message.text}`)
    .join('\n')

export const collapsesByDefault = (thread: CommentThread, cycleCount: number): boolean =>
  thread.status === 'done' && thread.lastCycle < cycleCount

export const previewOf = (text: string, max = 90): string => {
  const line = text.replace(/[*`#>]/g, '').replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}
