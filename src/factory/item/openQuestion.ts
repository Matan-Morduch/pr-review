import type { OpenQuestion } from '../../hub/openQuestions'
import { timeAgo } from '../../lib/time'

export const questionHeading = (question: Pick<OpenQuestion, 'askedAt'>, projectName: string, now = Date.now()): string => `Open question from the ${projectName ? `${projectName} ` : ''}lead · asked ${timeAgo(question.askedAt, now)}`

export const questionNote = (question: Pick<OpenQuestion, 'times' | 'found'>): string => [question.times > 1 ? `asked ${question.times} times` : '', question.found === 'chat' ? "found in the lead's chat" : ''].filter(Boolean).join(' · ')
