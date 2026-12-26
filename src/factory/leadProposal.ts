import type { OrchestratorAction } from '../hub/orchestrator'

type Proposed = Pick<OrchestratorAction, 'kind' | 'ticket' | 'state' | 'why' | 'text'>

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().replace(/\.$/, '')

// What your yes does, in plain words. The text of a command is for the page where you read it, never for a title.
export const sayProposal = (action: Proposed, nameOf: (ticket: string) => string): string => {
  const about = nameOf(action.ticket) || action.ticket
  switch (action.kind) {
    case 'state':
      return `Move "${about}" to ${action.state ?? 'another state'}`
    case 'agent':
      return `Let another Claude work on "${about}"`
    case 'comment':
      return `Comment on "${about}" in Linear`
    case 'slack':
      return 'Post a reply in Slack'
    case 'command':
      return oneLine(action.why ?? '') || 'Run a command on your machine'
  }
}

const detailOf = (action: Proposed) => (action.kind === 'command' ? 'a command that runs as you, read it first' : oneLine(action.text))

export const proposalWords = (actions: readonly Proposed[], nameOf: (ticket: string) => string): { title: string; detail: string } => {
  const [first, ...rest] = actions
  return {
    title: `${sayProposal(first, nameOf)}${rest.length > 0 ? ` and ${rest.length} more` : ''}`,
    detail: rest.length > 0 ? rest.map((action) => sayProposal(action, nameOf)).join(' · ') : detailOf(first),
  }
}
