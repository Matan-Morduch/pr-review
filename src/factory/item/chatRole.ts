import type { WorkKind } from '../../work/work'

interface ChatWith {
  via: 'work' | 'lead' | 'bug' | 'project'
  bug: string | null
  project: string | null
}

const TICKET = /^[A-Z][A-Z0-9]*-\d+$/

export const chatRole = (chat: ChatWith, workKind: WorkKind | null, ticket: string | null): { role: 'Lead' | 'Claude'; title: string } => {
  if (chat.via === 'bug') return { role: 'Claude', title: TICKET.test(chat.bug ?? '') ? `Claude · session of ${chat.bug}` : 'Claude · answers only, changes nothing' }
  if (chat.via !== 'work') return { role: 'Lead', title: `Claude · lead of ${ticket ?? chat.project}` }
  if (workKind === 'ticket') return { role: 'Lead', title: `Lead of ${ticket ?? chat.project} · the same session leads the build once the work is split` }
  return { role: 'Claude', title: 'Claude' }
}
