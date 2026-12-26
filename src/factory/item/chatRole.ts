import type { WorkKind } from '../../work/work'

interface ChatWith {
  via: 'work' | 'lead' | 'bug' | 'project'
  bug: string | null
  project: string | null
}

const TICKET = /^[A-Z][A-Z0-9]*-\d+$/

export const chatRole = (chat: ChatWith, workKind: WorkKind | null, ticket: string | null): { project: boolean; title: string } => {
  if (chat.via === 'bug') return { project: false, title: TICKET.test(chat.bug ?? '') ? `Claude’s conversation about ${chat.bug}` : 'Claude answers only, and changes nothing' }
  if (chat.via !== 'work') return { project: true, title: `Claude’s conversation about the whole project ${ticket ?? chat.project}` }
  if (workKind === 'ticket') return { project: true, title: `Claude’s conversation about the whole project ${ticket ?? chat.project}. Claude also builds from here.` }
  return { project: false, title: 'Claude' }
}
