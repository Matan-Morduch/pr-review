import { buildThreads, type ReplyRow, repliesToRead } from './threads'
import type { ReviewState } from './types'

export interface AskView {
  discussed: number
  latest: string | null
  ended: string | null
}

const TO_ORCHESTRATOR = /<send-to-orchestrator>[\s\S]*?<\/send-to-orchestrator>/g
const SEGMENTS = /\n\s*\n|\n(?=\s*(?:[-*]|\d+\.)\s)/
const ASKS = /\?|\b(choice|choose|decide|which one|which option|do you want|would you like|your call|up to you|still open)\b/i

const plain = (segment: string) =>
  segment
    .replace(/^\s*(?:[-*]|\d+\.)\s+/, '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const segmentsOf = (text: string) => text.replace(TO_ORCHESTRATOR, '').split(SEGMENTS).map(plain).filter(Boolean)

export const latestAskIn = (text: string): string | null => segmentsOf(text).findLast((segment) => ASKS.test(segment.replace(/`[^`]*`/g, ''))) ?? null

const firstSentence = (text: string): string | null => {
  const first = segmentsOf(text)[0]
  if (!first) return null
  const sentence = first.split(/(?<=[.!?])\s/)[0]
  return sentence.length > 200 ? `${sentence.slice(0, 199)}…` : sentence
}

export const askOf = (row: ReplyRow): AskView => {
  const talk = row.thread.messages.slice(row.thread.messages.indexOf(row.reply) + 1).filter((message) => message.pendingCommentId === undefined)
  const last = talk.at(-1)
  const lastOfClaude = talk.findLast((message) => message.role === 'claude')
  return {
    discussed: talk.length,
    latest: last?.role === 'claude' ? latestAskIn(last.text) : null,
    ended: lastOfClaude ? firstSentence(lastOfClaude.text) : null,
  }
}

export const askCounts = (rows: ReplyRow[]): { open: number; discussed: number } => {
  const open = rows.filter((row) => row.pending.length === 0)
  return { open: open.length, discussed: open.filter((row) => askOf(row).discussed > 0).length }
}

export const discussedAsks = (state: ReviewState): number => {
  const finished = state.cycles.filter((cycle) => cycle.finishedAt !== null).at(-1)
  return askCounts(repliesToRead(buildThreads(state), finished?.number ?? null).asks).discussed
}

export const conversationAnswer = (view: AskView): string =>
  [
    `We settled this in our conversation on this comment (the ${view.discussed} messages after your question, in the thread above).`,
    view.ended ? `It ended with: ${view.ended}` : null,
    'Act on where it ended; if it still leaves a choice open, ask me again instead of guessing.',
  ]
    .filter(Boolean)
    .join(' ')

export const NO_CHANGE_ANSWER = 'No change needed for this: leave the code as it is.'

const questions = (count: number) => `${count} question${count === 1 ? '' : 's'}`

export const askTitle = (open: number, discussed: number): string => {
  if (discussed === 0) return `Claude needs ${open} answer${open === 1 ? '' : 's'} from you`
  if (discussed === open) return `${questions(open)} discussed, not answered yet`
  return `${questions(open - discussed)} to answer · ${discussed} discussed, not answered yet`
}
