import type { OpenQuestion } from '../../hub/openQuestions'
import type { NextMove } from '../itemTypes'
import { timeAgo } from '../../lib/time'

export const questionHeading = (question: Pick<OpenQuestion, 'askedAt'>, projectName: string, now = Date.now()): string => `Open question from the ${projectName ? `${projectName} ` : ''}lead · asked ${timeAgo(question.askedAt, now)}`

export const questionNote = (question: Pick<OpenQuestion, 'times' | 'found'>): string => [question.times > 1 ? `asked ${question.times} times` : '', question.found === 'chat' ? "found in the lead's chat" : ''].filter(Boolean).join(' · ')

export const askedByNext = (next: Pick<NextMove, 'action'>, questions: readonly OpenQuestion[]): OpenQuestion | null =>
  next.action?.do === 'question' ? (questions.find((question) => question.id === next.action?.data?.question) ?? null) : null

// A ticket page opens the question Next asks only on Answer; a project page lists them all.
export const questionCards = (questions: readonly OpenQuestion[], shown: { list: boolean; asks: boolean; open: boolean }): readonly OpenQuestion[] => (shown.list || !shown.asks || shown.open ? questions : [])

const choiceText = (question: Pick<OpenQuestion, 'options' | 'recommended'>) =>
  question.options.map((option) => `${option.key}, ${option.text}${option.key === question.recommended ? ' (the lead recommends it)' : ''}`).join(question.options.length === 2 ? ', or ' : '; ')

const ended = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`)

export const questionPlain = (question: Pick<OpenQuestion, 'ticket' | 'options' | 'recommended'>, ticketName: string): string => {
  const about = `${question.ticket}${ticketName ? ` (${ticketName})` : ''}`
  const ask = question.options.length > 0 ? `The lead waits for your decision on ${about} before it goes on: ${ended(choiceText(question))} You can also answer in your own words.` : `The lead waits for your answer on ${about} before it goes on.`
  return `${ask} Your answer goes to the lead as your message.`
}
