import path from 'node:path'
import { answerMessage, answersOf, askSubject, cleanMarks, type DevtestQuestionMark, skipMessage, withMark } from '../src/hub/devtestQuestions.ts'
import { parseDevtest } from '../src/hub/devtest.ts'
import { listJobs, requestJob } from './jobs.ts'
import { runOrchestrator } from './orchestrator.ts'
import { serialized } from './serialized.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'

const FILE = path.join(DATA_DIR, 'devtest-questions.json')

export const allDevtestQuestionMarks = async () => cleanMarks(await readJson(FILE))
const readMarks = allDevtestQuestionMarks

export const loadDevtestQuestions = async (ticket: string) => ({ marks: (await readMarks()).filter((mark) => mark.project === ticket) })

const keep = (marks: readonly DevtestQuestionMark[]) => serialized(FILE, async () => writeJson(FILE, { marks: marks.reduce(withMark, await readMarks()) }))

// The lead hears of an answer or a skip first; only then is the question marked, so a failed send leaves it open.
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
    await runOrchestrator(ticket, { text: skipMessage(ticket, questions[0]), queue: true })
    await keep(mark('skipped'))
  } else throw new HttpError(400, 'Unknown action')
  return loadDevtestQuestions(ticket)
}
