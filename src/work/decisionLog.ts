import type { PrStateName } from '../factory/outsidePrs'
import type { DevtestQuestionMark } from '../hub/devtestQuestions'
import type { OpenQuestion } from '../hub/openQuestions'
import { isSettled } from '../hub/testSettled'
import { ownerName } from '../lib/owner'
import { type DecisionScope, DECISION_SCOPES, decisionsOf } from './decisions'
import type { WorkItem } from './work'

export interface LoggedDecision {
  at: string
  from: string
  question: string
  answer: string
}

export interface DecisionFacts {
  questions: readonly OpenQuestion[]
  marks: readonly DevtestQuestionMark[]
  // The pull requests the marks name: a fix that was closed without merging settled nothing.
  prs?: Readonly<Record<number, PrStateName | null>>
  work: Pick<WorkItem, 'questions' | 'answers' | 'planDecisions' | 'ideaDecisions' | 'partAnswers'> | null
}

const SCOPE: Record<DecisionScope, string> = { clarify: 'Spec', plan: 'Plan', idea: 'Idea' }

const ofWork = (work: NonNullable<DecisionFacts['work']>): LoggedDecision[] =>
  DECISION_SCOPES.flatMap((scope) => {
    const { questions, answers } = decisionsOf(work, scope)
    return answers.flatMap((answer) => {
      const question = questions.find((candidate) => candidate.id === answer.id)
      const option = question?.options.find((candidate) => candidate.key === answer.choice)
      const said = answer.own ?? (option ? `${option.key}, ${option.label}` : '')
      return said ? [{ at: answer.at, from: SCOPE[scope], question: question?.question ?? 'A question that is not in the list any more', answer: said }] : []
    })
  })

const ofMark = (mark: DevtestQuestionMark, prs: DecisionFacts['prs']): string => {
  if (mark.state === 'skipped') return 'Skipped: no answer and no change needed'
  if (mark.state !== 'answered' && !isSettled(mark, (pr) => prs?.[pr] ?? null)) return ''
  const said = mark.state === 'answered' ? (mark.answer ?? 'Answered') : (mark.note ?? 'Settled in the chat')
  return [said, mark.pr === undefined ? '' : `#${mark.pr}`].filter(Boolean).join(' · ')
}

// Everything the owner decided on a feature, newest first. Read from what is stored already, so it can never disagree with it.
export const decisionLog = ({ questions, marks, prs, work }: DecisionFacts): LoggedDecision[] =>
  [
    ...questions.flatMap((question) => (question.state !== 'open' && question.answer && question.answeredAt ? [{ at: question.answeredAt, from: `Claude · ${question.ticket}`, question: question.text, answer: question.answer }] : [])),
    ...marks.flatMap((mark) => {
      const answer = ofMark(mark, prs)
      return answer ? [{ at: mark.at, from: 'Test on demo', question: mark.question, answer }] : []
    }),
    ...(work ? ofWork(work) : []),
    ...(work?.partAnswers ?? []).map(({ part, ...said }) => ({ ...said, from: `Part ${part.slice(1)}` })),
  ].sort((left, right) => right.at.localeCompare(left.at))

const MAX_LISTED = 60
const MAX_LINE = 400
const oneLine = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line
}

export const decisionLogText = (log: readonly LoggedDecision[]): string => {
  if (log.length === 0) return ''
  const left = log.length - MAX_LISTED
  return [
    `What ${ownerName()} decided and what was settled so far, newest first (from the app). These answers stand: do not ask them again, and where two disagree the newer one wins.`,
    ...log.slice(0, MAX_LISTED).map((entry) => `- ${entry.at.slice(0, 10)} · ${entry.from}: ${oneLine(entry.question)}\n  ${oneLine(entry.answer)}`),
    ...(left > 0 ? [`${left} older ones are not listed; feature-notes.md has them.`] : []),
  ].join('\n')
}
