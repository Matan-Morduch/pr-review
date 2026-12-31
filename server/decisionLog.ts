import { decisionLog, decisionLogText, type LoggedDecision } from '../src/work/decisionLog.ts'
import type { WorkItem } from '../src/work/work.ts'
import { loadDevtestQuestions } from './devtestQuestions.ts'
import { allQuestions } from './orchestrator.ts'
import { findWork, findWorkOf, setDecisionsReader } from './work.ts'

const logOf = async (ticket: string | null, work: WorkItem | null): Promise<LoggedDecision[]> => {
  const [questions, { marks, prs }] = ticket ? await Promise.all([allQuestions([ticket]), loadDevtestQuestions(ticket)]) : [[], { marks: [], prs: {} }]
  return decisionLog({ questions, marks, prs, work })
}

// Read-only: nothing of this list is stored.
export const loadDecisionLog = async (ticket: string | null, workId: string | null): Promise<{ decisions: LoggedDecision[] }> => ({ decisions: await logOf(ticket, workId ? await findWork(workId) : null) })

// What was decided on a feature, as words for a prompt. Empty when nothing was.
export const decisionsTextOf = async (ticket: string): Promise<string> => decisionLogText(await logOf(ticket, await findWorkOf(ticket)))

setDecisionsReader(async (item) => decisionLogText(await logOf(item.ticket, item)))
