import { type ActionId, rowOf } from './autopilot'
import { STANDALONE } from './autopilotWork'
import type { InboxRequest } from './inboxTypes'
import { isFailedCheck, type ProposalCard } from './proposals'

export const ALWAYS_LABEL = 'Always do this for this project'
export const ALWAYS_TIP = 'Says yes now, and from now on the app does this by itself in this project'

// A failed check is a new decision each time, and a bug without a project has no table of its own.
export const canAlways = (card: Pick<ProposalCard, 'id' | 'project' | 'action'>): boolean => card.project !== STANDALONE && !isFailedCheck(card) && rowOf(card.action).levels.includes('self')

export const askAgainRequest = (project: string, action: ActionId): InboxRequest => ({ method: 'POST', path: '/api/autopilot/ask-again', body: { project, action } })

// What takes back a click, when the server says it can be taken back.
export const undoOf = (answer: unknown): InboxRequest | null => {
  const undo = typeof answer === 'object' && answer !== null && 'undo' in answer ? (answer as { undo: Partial<InboxRequest> | null }).undo : null
  return undo && undo.method === 'POST' && typeof undo.path === 'string' && undo.path.startsWith('/api/') ? { method: undo.method, path: undo.path, body: undo.body } : null
}
