import { answerMessage, answersOf, askSubject, type DevtestQuestionMark } from '../src/hub/devtestQuestions.ts'
import { parseDevtest } from '../src/hub/devtest.ts'
import { listJobs, requestJob } from './jobs.ts'
import { runOrchestrator } from './orchestrator.ts'
import { allDevtestQuestionMarks, keepMarks as keep } from './devtestMarks.ts'
import { shownHub } from './hub.ts'
import { HttpError } from './store.ts'

// `prs`: how the pull requests stand that settle a bug or a question.
export const loadDevtestQuestions = async (ticket: string) => {
  const marks = (await allDevtestQuestionMarks()).filter((mark) => mark.project === ticket)
  const named = new Set(marks.flatMap((mark) => (mark.pr === undefined ? [] : [mark.pr])))
  const known = named.size === 0 ? [] : (await shownHub()).projects.flatMap((project) => project.prs).filter((pr) => named.has(pr.number))
  return { marks, prs: Object.fromEntries(known.map((pr) => [pr.number, pr.state])) }
}

// The lead hears of an answer first; only then is the question marked, so a failed send leaves it open. A skip tells nobody: nothing changes.
export const markDevtestQuestions = async (ticket: string, body: Record<string, unknown>) => {
  const jobId = typeof body.job === 'string' ? body.job : ''
  const job = (await listJobs(ticket)).jobs.find((candidate) => candidate.id === jobId && candidate.kind === 'devtest')
  const known = parseDevtest(job?.result ?? null)?.questions ?? []
  const answers = body.action === 'answer' ? answersOf(body) : []
  const questions = body.action === 'answer' ? answers.map((pair) => pair.question) : Array.isArray(body.questions) ? [...new Set(body.questions.filter((question): question is string => typeof question === 'string'))] : []
  if (body.action === 'answer' && answers.length === 0) throw new HttpError(400, 'Write your answer first')
  if (!job || questions.length === 0 || questions.some((question) => !known.includes(question))) throw new HttpError(404, 'That question is not in the dev test any more')
  const at = new Date().toISOString()
  const mark = (state: DevtestQuestionMark['state']) => questions.map((question): DevtestQuestionMark => ({ project: ticket, job: job.id, question, state, at }))
  if (body.action === 'ask') {
    await requestJob(ticket, { kind: 'ask', subject: questions.length === 1 ? askSubject(questions[0]) : `${questions.length} questions`, input: { questions: questions.length === 1 ? questions[0] : questions.map((question, index) => `${index + 1}. ${question}`).join('\n') } })
    await keep(mark('asked'))
  } else if (body.action === 'answer') {
    await runOrchestrator(ticket, { text: answerMessage(ticket, answers), queue: true })
    await keep(answers.map((pair): DevtestQuestionMark => ({ project: ticket, job: job.id, question: pair.question, state: 'answered', answer: pair.answer, at })))
  } else if (body.action === 'skip') {
    if (questions.length !== 1) throw new HttpError(400, 'Skip one question at a time')
    await keep(mark('skipped'))
  } else throw new HttpError(400, 'Unknown action')
  return loadDevtestQuestions(ticket)
}
