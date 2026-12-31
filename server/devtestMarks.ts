import path from 'node:path'
import { cleanMarks, type DevtestQuestionMark, questionCardsOf, withMark } from '../src/hub/devtestQuestions.ts'
import { bugOutcome, parseDevtest } from '../src/hub/devtest.ts'
import type { Job } from '../src/hub/jobs.ts'
import { fixedText, type OpenOfTest, settleMark, type TestSettled } from '../src/hub/testSettled.ts'
import { serialized } from './serialized.ts'
import { DATA_DIR, readJson, writeJson } from './store.ts'

// How each bug and question of the tests on demo was closed: by you on the page, or by Claude on the project in the chat.
const FILE = path.join(DATA_DIR, 'devtest-questions.json')

export const allDevtestQuestionMarks = async (): Promise<DevtestQuestionMark[]> => cleanMarks(await readJson(FILE))

export const keepMarks = (marks: readonly DevtestQuestionMark[]) => serialized(FILE, async () => writeJson(FILE, { marks: marks.reduce(withMark, await allDevtestQuestionMarks()) }))

const lastTest = (jobs: readonly Job[]) => jobs.findLast((job) => job.kind === 'devtest' && !job.input.scope && job.state === 'done')

export const openOfLastTest = async (jobs: readonly Job[]): Promise<OpenOfTest | null> => {
  const job = lastTest(jobs)
  const report = parseDevtest(job?.result ?? null)
  if (!job || !report) return null
  const marks = (await allDevtestQuestionMarks()).filter((mark) => mark.job === job.id)
  const closed = new Set(marks.filter((mark) => mark.state === 'settled').map((mark) => mark.question))
  const cards = questionCardsOf(job, report.questions, marks, jobs, [])
  return {
    job: job.id,
    bugs: report.bugs.flatMap((bug, index) => (closed.has(bug.title) || !['none', 'failed'].includes(bugOutcome(bug.title, job.dismissed ?? [], [...jobs]).state) ? [] : [{ index, title: bug.title }])),
    // An answered question stays in the list until a pull request is named for it, or it is said to need none.
    questions: cards.flatMap((card, index) => (card.state === 'open' || card.state === 'asked' || (card.state === 'answered' && !card.pr && !card.note) ? [{ index, text: card.answer ? `${card.question} (answered: ${card.answer})` : card.question }] : [])),
  }
}

// For the next test of the whole feature: what was fixed since the last one.
export const fixedSinceLastTest = async (project: string, jobs: readonly Job[], prs: readonly { number: number; state: 'open' | 'closed' | 'merged' }[]): Promise<string> =>
  fixedText((await allDevtestQuestionMarks()).filter((mark) => mark.project === project), (number) => prs.find((pr) => pr.number === number)?.state ?? null, lastTest(jobs.filter((job) => job.ticket === project))?.finishedAt ?? null)

export const settleFromChat = async (project: string, jobs: readonly Job[], settled: readonly TestSettled[]): Promise<void> => {
  if (settled.length === 0) return
  const known = await allDevtestQuestionMarks()
  const at = new Date().toISOString()
  const marks = settled.flatMap((entry) => {
    const report = parseDevtest(jobs.find((job) => job.id === entry.job && job.ticket === project)?.result ?? null)
    const text = entry.kind === 'B' ? report?.bugs[entry.index]?.title : report?.questions[entry.index]
    return text ? [settleMark(known.find((mark) => mark.job === entry.job && mark.question === text), project, entry.job, text, entry, at)] : []
  })
  if (marks.length > 0) await keepMarks(marks)
}
