import { unreadReplies } from './prFacts'
import { askOf } from '../review/discussedAsk'
import { buildThreads, repliesToRead } from '../review/threads'
import { emptyReview, type ReviewState } from '../review/types'

export interface ReviewFact {
  cycle: number | null
  sentAt: string | null
  finishedAt: string | null
  repliedAt: string | null
  approved: boolean
  unread: boolean
  questions: string[]
  discussed?: number
  done: number
  leftAsIs: number
  answered: number
}

export const reviewFact = (stored: Partial<ReviewState>): ReviewFact => {
  const state: ReviewState = { ...emptyReview(), ...stored }
  const last = state.cycles.at(-1)
  const finished = state.cycles.filter((cycle) => cycle.finishedAt !== null).at(-1)
  const { asks } = repliesToRead(buildThreads(state), finished?.number ?? null)
  const open = asks.filter((row) => row.pending.length === 0)
  const replies = finished?.replies ?? []
  const count = (...wanted: string[]) => replies.filter((reply) => wanted.includes(reply.status)).length
  return {
    cycle: last?.number ?? null,
    sentAt: last?.sentAt ?? null,
    finishedAt: last?.finishedAt ?? null,
    repliedAt: finished?.finishedAt ?? null,
    approved: Boolean(state.approval),
    unread: !state.approval && unreadReplies(state) !== null,
    questions: open.map((row) => askOf(row).latest ?? row.reply.text),
    discussed: open.filter((row) => askOf(row).discussed > 0).length,
    done: count('done'),
    leftAsIs: count('partly', 'not-done'),
    answered: count('answered'),
  }
}

export const isWorkingOn = (fact: ReviewFact): boolean => fact.sentAt !== null && fact.finishedAt === null

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

export const repliesText = (fact: ReviewFact): string => {
  const asked = fact.done + fact.leftAsIs
  const parts = [
    asked > 0 ? `Claude did ${fact.done} of ${plural(asked, 'request')}` : '',
    fact.leftAsIs > 0 ? `left ${fact.leftAsIs} as is` : '',
    fact.answered > 0 ? `${asked > 0 ? 'answered' : 'Claude answered'} ${plural(fact.answered, 'question')}` : '',
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(', ') : 'Claude finished its turn'
}
