import path from 'node:path'
import { answerMessage, askSubject, cleanMarks, type DevtestQuestionMark, MAX_ANSWER, skipMessage, withMark } from '../src/hub/devtestQuestions.ts'
import { parseDevtest } from '../src/hub/devtest.ts'
import { listJobs, requestJob } from './jobs.ts'
import { runOrchestrator } from './orchestrator.ts'
import { serialized } from './serialized.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'

const FILE = path.join(DATA_DIR, 'devtest-questions.json')

const readMarks = async () => cleanMarks(await readJson(FILE))

export const loadDevtestQuestions = async (ticket: string) => ({ marks: (await readMarks()).filter((mark) => mark.project === ticket) })

const keep = (marks: readonly DevtestQuestionMark[]) => serialized(FILE, async () => writeJson(FILE, { marks: marks.reduce(withMark, await readMarks()) }))

// The lead hears of an answer or a skip first; only then is the question marked, so a failed send leaves it open.
export const markDevtestQuestions = async (ticket: string, body: Record<string, unknown>) => {
  const jobId = typeof body.job === 'string' ? body.job : ''
  const job = (await listJobs(ticket)).jobs.find((candidate) => candidate.id === jobId && candidate.kind === 'devtest')
  const known = parseDevtest(job?.result ?? null)?.questions ?? []
  const questions = Array.isArray(body.questions) ? [...new Set(body.questions.filter((question): question is string => typeof question === 'string'))] : []
  if (!job || questions.length === 0 || questions.some((question) => !known.includes(question))) throw new HttpError(404, 'That question is not in the dev test any more')
  const at = new Date().toISOString()
  const mark = (state: DevtestQuestionMark['state'], answer?: string) => questions.map((question): DevtestQuestionMark => ({ project: ticket, job: job.id, question, state, ...(answer ? { answer } : {}), at }))
  if (body.action === 'ask') {
    await requestJob(ticket, { kind: 'ask', subject: questions.length === 1 ? askSubject(questions[0]) : `${questions.length} questions`, input: { questions: questions.length === 1 ? questions[0] : questions.map((question, index) => `${index + 1}. ${question}`).join('\n') } })
    await keep(mark('asked'))
  } else if (body.action === 'answer' || body.action === 'skip') {
    if (questions.length !== 1) throw new HttpError(400, 'Answer one question at a time')
    const answer = typeof body.text === 'string' ? body.text.trim().slice(0, MAX_ANSWER) : ''
    if (body.action === 'answer' && !answer) throw new HttpError(400, 'Write your answer first')
    await runOrchestrator(ticket, { text: body.action === 'answer' ? answerMessage(ticket, questions[0], answer) : skipMessage(ticket, questions[0]), queue: true })
    await keep(body.action === 'answer' ? mark('answered', answer) : mark('skipped'))
  } else throw new HttpError(400, 'Unknown action')
  return loadDevtestQuestions(ticket)
}
