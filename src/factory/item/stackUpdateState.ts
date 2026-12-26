import type { ClaudeRun, QueuedClaudeRun } from '../../api'
import { runWhat } from '../activity/activityView'
import { parseUpdate, type UpdateResult } from '../stackUpdate'

export interface SentUpdate {
  at: string
  runId: string | null
  sawQueue: boolean
}

export type UpdateState =
  | { at: 'ready' }
  | { at: 'sending' }
  | { at: 'waiting'; on: string; since: string }
  | { at: 'running'; since: string }
  | { at: 'done'; text: string; good: boolean }
  | { at: 'failed'; text: string }

const RESULT_WORDS: Record<UpdateResult['status'], string> = {
  restacked: 'updated and pushed',
  conflict: 'stopped on a conflict',
  skipped: 'skipped',
  'not-reached': 'not reached',
}

const firstLine = (text: string | null) => (text ?? '').trim().split('\n')[0].slice(0, 240)

const doneOf = (result: string | null): UpdateState => {
  const results = parseUpdate(result ?? '')
  if (results.length === 0) return { at: 'done', text: firstLine(result) || 'Done.', good: true }
  const text = results.map((entry) => `#${entry.pr} ${RESULT_WORDS[entry.status] ?? entry.status}${entry.note ? `: ${entry.note.replace(/\.$/, '')}` : ''}.`).join(' ')
  return { at: 'done', text, good: results.every((entry) => entry.status === 'restacked') }
}

// What the update sheet says, from the stream of the session it runs in.
export const updateState = ({ sent, run, queued }: { sent: SentUpdate | null; run: ClaudeRun | null; queued: QueuedClaudeRun | null }): UpdateState => {
  const waiting = queued?.kind === 'restack' ? queued : null
  if (waiting && !waiting.skipped) return { at: 'waiting', on: runWhat(waiting.waitingOnKind ?? '', 'another run'), since: waiting.queuedAt }
  const restack = run?.kind === 'restack' ? run : null
  if (!sent) return restack?.status === 'running' ? { at: 'running', since: restack.startedAt } : { at: 'ready' }
  if (waiting?.skipped) return { at: 'failed', text: waiting.skipped }
  const ours = restack && (sent.runId ? restack.id === sent.runId : restack.startedAt >= sent.at) ? restack : null
  if (!ours) return sent.runId || !sent.sawQueue ? { at: 'sending' } : { at: 'failed', text: 'The update no longer waits and did not start. Press Update again.' }
  if (ours.status === 'running') return { at: 'running', since: ours.startedAt }
  if (ours.status === 'error') return { at: 'failed', text: firstLine(ours.result) || 'The update stopped without saying why. Try again.' }
  return doneOf(ours.result)
}
