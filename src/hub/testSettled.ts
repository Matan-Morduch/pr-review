import type { DevtestQuestionMark } from './devtestQuestions'
import type { PrStateName } from '../factory/outsidePrs'

// What the last test on demo left open, and how Claude on the project tells the app that one of them is settled.
export interface OpenOfTest {
  job: string
  bugs: { index: number; title: string }[]
  questions: { index: number; text: string }[]
}

export interface TestSettled {
  job: string
  kind: 'B' | 'Q'
  index: number
  pr: number | null
  note: string
}

const BLOCK = /<test-settled item="([A-Za-z0-9-]{1,64}):([BQ])(\d{1,3})"(?:\s+pr="#?(\d{1,7})")?\s*>([\s\S]*?)<\/test-settled>/g
const MAX_NOTE = 300

export const TEST_SETTLED_RULE = 'When a bug or question from the test on demo is settled, whether the owner answered it in this chat, a pull request fixes it, or it is as designed, say so once with <test-settled item="the id in front of it" pr="123">one line: what was decided or fixed</test-settled>. Leave pr out when no pull request belongs to it. The app then stops asking about it.'

export const openOfTestText = (open: OpenOfTest | null): string => {
  if (!open || open.bugs.length + open.questions.length === 0) return ''
  return [
    'Still open from the last test on demo (the app shows them as waiting for an answer):',
    ...open.bugs.map((bug) => `- ${open.job}:B${bug.index} bug: ${bug.title}`),
    ...open.questions.map((question) => `- ${open.job}:Q${question.index} question: ${question.text}`),
    TEST_SETTLED_RULE,
  ].join('\n')
}

export const parseTestSettled = (answer: string): { text: string; settled: TestSettled[] } => {
  const settled: TestSettled[] = []
  const text = answer.replace(BLOCK, (_whole, job: string, kind: 'B' | 'Q', index: string, pr: string | undefined, body: string) => {
    const note = body.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE)
    settled.push({ job, kind, index: Number(index), pr: pr ? Number(pr) : null, note })
    return `(Settled from the test on demo${pr ? `, #${pr}` : ''}${note ? `: ${note}` : ''})`
  })
  return { text: settled.length > 0 ? text.trim() : answer, settled }
}

// An answer you gave keeps its words; the pull request is added to it.
export const settleMark = (known: DevtestQuestionMark | undefined, project: string, job: string, question: string, settled: Pick<TestSettled, 'pr' | 'note'>, at: string): DevtestQuestionMark => ({
  ...(known?.state === 'answered' ? known : { project, job, question, state: 'settled' as const, at }),
  ...(settled.note ? { note: settled.note } : {}),
  ...(settled.pr === null ? {} : { pr: settled.pr }),
})

export interface SettledFacts {
  note?: string
  pr?: number
}

// A pull request closed without merging fixed nothing, so the bug or question is open again.
export const isSettled = (mark: (SettledFacts & { state: string }) | undefined, stateOf: (pr: number) => PrStateName | null): boolean => mark?.state === 'settled' && !(mark.pr !== undefined && stateOf(mark.pr) === 'closed')

export const settledWords = (mark: SettledFacts, stateOf: (pr: number) => PrStateName | null, testing: boolean): string => {
  if (mark.pr === undefined) return mark.note ? `Settled: ${mark.note}` : 'Settled in the chat'
  const state = stateOf(mark.pr)
  if (state === 'merged') return `Fixed in #${mark.pr} · ${testing ? 'checking on demo' : 'the next test on demo checks it'}`
  return state === 'closed' ? `#${mark.pr} was closed without merging` : `Fix in #${mark.pr}, not merged yet`
}

// For the next test: what is fixed and merged since, one line each.
export const fixedText = (marks: readonly DevtestQuestionMark[], stateOf: (pr: number) => PrStateName | null, since: string | null): string =>
  marks.flatMap((mark) => (mark.pr !== undefined && stateOf(mark.pr) === 'merged' && (since === null || mark.at >= since) ? [`- ${mark.question} (#${mark.pr})`] : [])).slice(-20).join('\n')
