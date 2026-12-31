import { sessionOfPart } from '../src/factory/itemFeature.ts'
import { answerText } from '../src/hub/terminals.ts'
import { markAnswered, terminalsNow } from './herdrAgents.ts'
import { allMachines } from './machines.ts'
import { HttpError } from './store.ts'
import { runRemoteNode } from './vm.ts'
import { findWork, keepPartAnswers, REMOTE_SCRIPTS } from './work.ts'

const MAX_ANSWER = 4000
const SEND_TIMEOUT_MS = 120_000
const sending = new Set<string>()

// The owner's answer from the page to a Claude that waits in a terminal of this work item, and only to the question that was on the page.
export const answerPart = async (id: string, body: Record<string, unknown>): Promise<{ ok: true }> => {
  const item = await findWork(id)
  const part = typeof body.part === 'string' ? body.part : ''
  const session = item && sessionOfPart(item, part)
  if (!session) throw new HttpError(404, 'This part has no terminal')
  const terminal = terminalsNow()?.terminals.find((entry) => entry.machine === session.machine && entry.name === session.name)
  if (!terminal || terminal.state !== 'asks' || !terminal.askId || terminal.askId !== body.ask) throw new HttpError(409, 'Claude does not wait for this question any more. Reload the page.')
  const answers = (Array.isArray(body.answers) ? body.answers : []).map((entry) => (typeof entry === 'string' ? entry.trim().slice(0, MAX_ANSWER) : ''))
  if (answers.length !== terminal.questions.length || answers.some((entry) => !entry)) throw new HttpError(400, 'Answer every question first')
  const machine = (await allMachines()).find((entry) => entry.id === session.machine)
  if (!machine) throw new HttpError(409, 'Its machine is not in Settings any more')
  if (sending.has(terminal.askId)) throw new HttpError(409, 'Your answer is on its way already')
  sending.add(terminal.askId)
  try {
    const sent = await runRemoteNode<{ ok?: true; error?: string }>(REMOTE_SCRIPTS.answer(), { name: session.name, ask: terminal.askId, text: answerText(terminal.questions, answers) }, machine.host, SEND_TIMEOUT_MS)
    if (!sent.ok) throw new HttpError(502, sent.error ?? 'Your answer was not sent')
    markAnswered(session.machine, session.name)
    const at = new Date().toISOString()
    await keepPartAnswers(id, terminal.questions.map((entry, position) => ({ at, part, question: entry.question, answer: answers[position] })))
    return { ok: true }
  } finally {
    sending.delete(terminal.askId)
  }
}
