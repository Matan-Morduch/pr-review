import type { Answer, Question, WorkItem } from './work'
import { ownerName } from '../lib/owner'

export type DecisionScope = 'clarify' | 'plan' | 'idea'

export interface DecisionSet {
  questions: Question[]
  answers: Answer[]
}

export const DECISION_SCOPES: DecisionScope[] = ['clarify', 'plan', 'idea']

export const emptyDecisions = (): DecisionSet => ({ questions: [], answers: [] })

type WithDecisions = Pick<WorkItem, 'questions' | 'answers' | 'planDecisions' | 'ideaDecisions'>

export const decisionsOf = (item: WithDecisions, scope: DecisionScope): DecisionSet =>
  scope === 'clarify' ? { questions: item.questions, answers: item.answers } : scope === 'plan' ? item.planDecisions : item.ideaDecisions

export const withDecisions = <T extends WithDecisions>(item: T, scope: DecisionScope, set: DecisionSet): T =>
  scope === 'clarify' ? { ...item, questions: set.questions, answers: set.answers } : scope === 'plan' ? { ...item, planDecisions: set } : { ...item, ideaDecisions: set }

export class DecisionError extends Error {}

export const answerDecision = (set: DecisionSet, raw: Record<string, unknown>, at: string): DecisionSet => {
  const id = typeof raw.id === 'string' ? raw.id : ''
  const question = set.questions.find((candidate) => candidate.id === id)
  if (!question) throw new DecisionError('Unknown question')
  const own = typeof raw.own === 'string' && raw.own.trim() ? raw.own.trim().slice(0, 4000) : null
  const choice = !own && typeof raw.choice === 'string' && question.options.some((option) => option.key === raw.choice) ? raw.choice : null
  if (!own && !choice) throw new DecisionError('Pick an option or write your own answer')
  return { ...set, answers: [...set.answers.filter((answer) => answer.id !== id || answer.sentAt !== null), { id, choice, own, at, sentAt: null }] }
}

const answered = (set: DecisionSet, id: string) => set.answers.some((answer) => answer.id === id)

export const acceptRecommended = (set: DecisionSet, at: string): DecisionSet => ({
  ...set,
  answers: [
    ...set.answers,
    ...set.questions
      .filter((question) => !answered(set, question.id) && question.recommended !== null && question.options.some((option) => option.key === question.recommended))
      .map((question) => ({ id: question.id, choice: question.recommended, own: null, at, sentAt: null })),
  ],
})

export const openDecisions = (set: DecisionSet): Question[] => set.questions.filter((question) => !answered(set, question.id))

export const unsentDecisions = (set: DecisionSet): number => set.answers.filter((answer) => answer.sentAt === null).length

export const decisionsText = (set: DecisionSet): string =>
  set.answers
    .filter((answer) => answer.sentAt === null)
    .map((answer) => {
      const question = set.questions.find((candidate) => candidate.id === answer.id)
      const chosen = question?.options.find((option) => option.key === answer.choice)
      const reply = answer.own ? `${ownerName()}'s own answer, word for word: ${answer.own}` : chosen ? `Option ${chosen.key}: ${chosen.label}` : 'No answer'
      return `- ${answer.id}: ${question?.question ?? '(question)'}\n  ${reply}`
    })
    .join('\n')

export const markSent = (set: DecisionSet, at: string): DecisionSet => ({ ...set, answers: set.answers.map((answer) => (answer.sentAt === null ? { ...answer, sentAt: at } : answer)) })

export const replaceDecisions = (set: DecisionSet, found: Question[]): DecisionSet => {
  const unchanged = (id: string) => {
    const old = set.questions.find((question) => question.id === id)
    return found.some((question) => question.id === id && question.question === old?.question)
  }
  const left = set.questions.filter((question) => answered(set, question.id) && !found.some((candidate) => candidate.id === question.id))
  const kept = (id: string) => left.some((question) => question.id === id)
  return { questions: [...left, ...found], answers: set.answers.filter((answer) => answer.sentAt !== null || unchanged(answer.id) || kept(answer.id)) }
}
