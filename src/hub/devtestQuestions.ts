export type DevtestQuestionState = 'answered' | 'skipped' | 'asked' | 'settled'

export interface DevtestQuestionMark {
  project: string
  job: string
  question: string
  state: DevtestQuestionState
  answer?: string
  // What Claude on the project said about it, and the pull request that settles it.
  note?: string
  pr?: number
  at: string
}

export interface QuestionReply {
  who: string
  text: string
}

export interface DevtestQuestionCard {
  question: string
  state: 'open' | DevtestQuestionState
  answer?: string
  note?: string
  pr?: number
  reply?: QuestionReply
}

const STATES = new Set<string>(['answered', 'skipped', 'asked', 'settled'])
const MAX_MARKS = 2000
export const MAX_ANSWER = 2000
const BULK_SUBJECT = /^\d+ questions?$/

const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

export const cleanMarks = (value: unknown): DevtestQuestionMark[] =>
  (Array.isArray((value as { marks?: unknown } | null)?.marks) ? ((value as { marks: unknown[] }).marks) : [])
    .flatMap((entry): DevtestQuestionMark[] => {
      const mark = entry as Partial<Record<keyof DevtestQuestionMark, unknown>> | null
      if (!mark || !isText(mark.project) || !isText(mark.job) || !isText(mark.question) || !isText(mark.at) || typeof mark.state !== 'string' || !STATES.has(mark.state)) return []
      const state = mark.state as DevtestQuestionState
      return [{ project: mark.project, job: mark.job, question: mark.question, state, answer: state === 'answered' && isText(mark.answer) ? mark.answer : undefined, ...(isText(mark.note) ? { note: mark.note } : {}), ...(typeof mark.pr === 'number' ? { pr: mark.pr } : {}), at: mark.at }]
    })
    .slice(-MAX_MARKS)

const sameQuestion = (left: Pick<DevtestQuestionMark, 'project' | 'job' | 'question'>, right: Pick<DevtestQuestionMark, 'project' | 'job' | 'question'>) => left.project === right.project && left.job === right.job && left.question === right.question

export const withMark = (marks: readonly DevtestQuestionMark[], mark: DevtestQuestionMark): DevtestQuestionMark[] => [...marks.filter((known) => !sameQuestion(known, mark)), mark].slice(-MAX_MARKS)

const plain = (question: string) => question.replace(/^\s*\d+[.)]\s*/, '').trim().toLowerCase()

export const questionCardsOf = (
  devtest: { id: string; createdAt: string },
  questions: readonly string[],
  marks: readonly DevtestQuestionMark[],
  jobs: readonly { kind: string; subject: string; state: string; createdAt: string }[],
  replies: readonly { question: string; reply: QuestionReply | null }[],
): DevtestQuestionCard[] => {
  // Before questions could be asked one by one, Post questions to Slack sent all of them in one job.
  const postedTogether = jobs.some((job) => job.kind === 'ask' && BULK_SUBJECT.test(job.subject) && job.createdAt > devtest.createdAt && job.state !== 'failed')
  return questions.map((question) => {
    const mark = marks.find((known) => known.job === devtest.id && known.question === question)
    const state = mark?.state ?? (postedTogether ? 'asked' : 'open')
    const reply = state === 'asked' ? replies.find((entry) => entry.reply && plain(entry.question) === plain(question))?.reply : undefined
    return { question, state, ...(mark?.answer ? { answer: mark.answer } : {}), ...(mark?.note ? { note: mark.note } : {}), ...(mark?.pr ? { pr: mark.pr } : {}), ...(reply ? { reply } : {}) }
  })
}

export const askSubject = (question: string) => `Question: ${question}`.slice(0, 120)

export interface AnswerPair {
  question: string
  answer: string
}

const ACT = 'Act on it: change the code, the copy, the tests or the plan, or open a ticket, whatever the answer calls for.'

export const answerMessage = (ticket: string, pairs: readonly AnswerPair[]) =>
  pairs.length === 1
    ? [`I answered a question that the dev test of ${ticket} left for product.`, `Question: ${pairs[0].question}`, `My answer: ${pairs[0].answer}`, `${ACT} Then write the question and my answer into feature-notes.md.`].join('\n\n')
    : [
        `I answered ${pairs.length} questions that the dev test of ${ticket} left for product.`,
        ...pairs.map((pair, index) => `${index + 1}. Question: ${pair.question}\nMy answer: ${pair.answer}`),
        `Act on each: change the code, the copy, the tests or the plan, or open a ticket, whatever the answer calls for. Then write every question and my answer into feature-notes.md.`,
      ].join('\n\n')

export const answersToSend = (drafts: Readonly<Record<string, string>>, open: readonly string[]): AnswerPair[] =>
  open.flatMap((question) => {
    const answer = (drafts[question] ?? '').trim().slice(0, MAX_ANSWER)
    return answer ? [{ question, answer }] : []
  })

export const draftsOf = (kept: string): Record<string, string> => {
  try {
    const parsed: unknown = JSON.parse(kept)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
  } catch {
    return {}
  }
}

// An older open page still sends one answer as { questions: [q], text }.
export const answersOf = (body: Record<string, unknown>): AnswerPair[] => {
  const raw = Array.isArray(body.answers) ? body.answers : Array.isArray(body.questions) && body.questions.length === 1 ? [{ question: body.questions[0], text: body.text }] : []
  const byQuestion = new Map<string, string>()
  for (const entry of raw) {
    const { question, text } = (entry ?? {}) as { question?: unknown; text?: unknown }
    const answer = typeof text === 'string' ? text.trim().slice(0, MAX_ANSWER) : ''
    if (isText(question) && answer) byQuestion.set(question, answer)
  }
  return [...byQuestion].map(([question, answer]) => ({ question, answer }))
}
