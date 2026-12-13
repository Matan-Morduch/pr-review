import type { WorkItem } from '../work/work'

// Same conversation, machine and branch; what was found goes into the notes, so the idea starts from it.
export const asIdea = (item: WorkItem, at: string): WorkItem => {
  const found = item.alert ? [item.alert.summary, item.alert.cause && `Cause: ${item.alert.cause}`] : item.task ? item.task.plan.map((step, index) => `${index + 1}. ${step.title}`) : []
  const ticket = item.ticket ? `https://linear.app/sayanchor/issue/${item.ticket}` : null
  return {
    ...item,
    kind: 'idea',
    stage: 'explore',
    step: null,
    ticket: null,
    alert: null,
    task: null,
    ticketDraft: null,
    links: ticket && !item.links.some((link) => link.url.includes(item.ticket ?? '')) ? [...item.links, { url: ticket, kind: 'linear', addedAt: at, sentAt: null }] : item.links,
    notes: [item.notes, found.filter(Boolean).join('\n')].filter(Boolean).join('\n\n'),
    notesAt: at,
  }
}
