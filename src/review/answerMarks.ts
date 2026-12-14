import type { QuestionThread } from './types'

// 'new': Claude answered and you have not seen it yet. 'asked': your question still waits for an answer.
export type AnswerMark = 'new' | 'asked'
export type SeenAnswers = Readonly<Record<string, string>>
interface StepKeys {
  id: string
  keys: Readonly<Record<string, readonly string[]>>
}

// The first message's time keeps two PRs' thread number 1 apart.
export const threadKey = (thread: QuestionThread): string => `${thread.id}:${thread.messages[0]?.at ?? ''}`

export const markOf = (thread: QuestionThread, seen: SeenAnswers): AnswerMark | null => {
  const last = thread.messages.at(-1)
  if (!last) return null
  if (last.role === 'me') return 'asked'
  const seenAt = seen[threadKey(thread)]
  return seenAt === undefined || last.at > seenAt ? 'new' : null
}

export const stepOfThread = (thread: QuestionThread, sections: readonly StepKeys[]): string | null =>
  (thread.sectionId && sections.some((section) => section.id === thread.sectionId) ? thread.sectionId : null) ??
  sections.find((section) => section.keys[thread.path]?.includes(thread.lineKey))?.id ??
  null

const stronger = (one: AnswerMark | undefined, other: AnswerMark): AnswerMark => (one === 'new' || other === 'new' ? 'new' : 'asked')

const marksBy = (threads: readonly QuestionThread[], seen: SeenAnswers, keyOf: (thread: QuestionThread) => string | null): Map<string, AnswerMark> => {
  const marks = new Map<string, AnswerMark>()
  for (const thread of threads) {
    const mark = markOf(thread, seen)
    const key = keyOf(thread)
    if (mark && key !== null) marks.set(key, stronger(marks.get(key), mark))
  }
  return marks
}

export const marksByStep = (threads: readonly QuestionThread[], sections: readonly StepKeys[], seen: SeenAnswers) => marksBy(threads, seen, (thread) => stepOfThread(thread, sections))
export const marksByPath = (threads: readonly QuestionThread[], seen: SeenAnswers) => marksBy(threads, seen, (thread) => thread.path)

/** The threads with an answer you have not seen, in the order of the steps; those in no step come last. */
export const newAnswers = (threads: readonly QuestionThread[], sections: readonly StepKeys[], seen: SeenAnswers): QuestionThread[] => {
  const place = (thread: QuestionThread) => {
    const step = stepOfThread(thread, sections)
    return step === null ? sections.length : sections.findIndex((section) => section.id === step)
  }
  return threads.filter((thread) => markOf(thread, seen) === 'new').sort((one, other) => place(one) - place(other) || one.id - other.id)
}
