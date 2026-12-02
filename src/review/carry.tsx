import { createContext, useContext } from 'react'
import type { CommentThread } from './threads'
import type { ReviewComment, ReviewState } from './types'

const PR_MENTION = /(^|[^\w&/]|[\w.-]+\/[\w.-]+)#(\d{3,})\b/g
const MAX_TARGETS = 3

export const otherPrsIn = (text: string, ownNumber: number): number[] =>
  [...new Set([...text.matchAll(PR_MENTION)].map((match) => Number(match[2])))].filter((number) => number !== ownNumber).slice(0, MAX_TARGETS)

export const carryNote = (number: number) => `Carried to #${number}: added to its next review.`

export const carryTargets = (thread: CommentThread, ownNumber: number): number[] => {
  const lastReply = thread.messages.findLast((message) => message.role === 'claude' && message.status !== undefined)
  if (!lastReply) return []
  const carried = new Set(thread.messages.map((message) => message.text))
  return otherPrsIn(lastReply.text, ownNumber).filter((number) => !carried.has(carryNote(number)))
}

export const carriedText = (thread: CommentThread, fromRef: string): string => {
  const asked = thread.messages.filter((message) => message.role === 'me' && message.text !== '' && !message.text.startsWith('Carried to #')).map((message) => message.text.trim())
  const lastReply = thread.messages.findLast((message) => message.role === 'claude' && message.status !== undefined)
  return [
    `Carried over from my review of ${fromRef} (comment #${thread.id}${thread.path ? `, ${thread.path} ${thread.lineLabel}` : ''}). Do the part of it that belongs to this PR.`,
    '',
    'What I asked there:',
    ...asked.map((text) => `> ${text.replace(/\n/g, '\n> ')}`),
    ...(lastReply ? ['', 'What you answered there:', `> ${lastReply.text.trim().replace(/\n/g, '\n> ')}`] : []),
  ].join('\n')
}

export const withCarriedComment = (ready: ReviewState, text: string): ReviewState => {
  const last = ready.cycles[ready.cycles.length - 1]
  if (!last || last.sentAt !== null || last.comments.some((comment) => comment.text === text)) return ready
  const created: ReviewComment = {
    id: ready.nextCommentId,
    sectionId: null,
    path: null,
    lineKey: null,
    lineLabel: 'Carried from another PR',
    excerpt: '',
    text,
    createdAt: new Date().toISOString(),
  }
  return {
    ...ready,
    cycles: ready.cycles.map((cycle) => (cycle === last ? { ...cycle, comments: [...cycle.comments, created] } : cycle)),
    nextCommentId: ready.nextCommentId + 1,
  }
}

export interface CarryControl {
  ownNumber: number
  busyFor: string | null
  carry: (thread: CommentThread, number: number) => void
}

const CarryContext = createContext<CarryControl | null>(null)
export const CarryProvider = CarryContext.Provider
export const useCarry = () => useContext(CarryContext)
