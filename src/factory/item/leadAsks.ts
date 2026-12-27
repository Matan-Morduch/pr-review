import type { ActionStatus, Handoff, OrchestratorAction, OrchestratorMessage } from '../../hub/orchestrator'
import { keptForOwner } from '../../work/runAsYou'
import type { Tone } from '../ui/kit'

export interface AskButton {
  label: string
  do: 'run' | 'skip' | 'send' | 'relay'
  primary?: boolean
  disabled?: boolean
  // Said once more before it runs.
  sure?: string
}

export interface LeadAsk {
  id: string
  index: number
  title: string
  tone: Tone
  state: string
  text: string
  code?: string
  note?: string
  href?: string
  watch?: string
  output?: { label: string; text: string; open: boolean }
  answer?: string
  buttons: AskButton[]
}

const ACTION: Record<ActionStatus, [Tone, string]> = {
  proposed: ['you', 'waits for your click'],
  running: ['moving', 'working…'],
  done: ['done', 'finished'],
  started: ['moving', 'another Claude started'],
  failed: ['stopped', 'failed'],
  skipped: ['waiting', 'skipped'],
}

const titleOf = (action: OrchestratorAction): string => {
  if (action.kind === 'state') return `Move ${action.ticket} to ${action.state}`
  if (action.kind === 'comment') return `Comment on ${action.ticket} in Linear`
  if (action.kind === 'slack') return 'Reply in the Slack thread'
  return action.kind === 'command' ? `Run as you: ${action.why || 'a command'}` : `Start another Claude for ${action.ticket}`
}

const GO: Record<OrchestratorAction['kind'], string> = { state: 'Move', agent: 'Start another Claude', comment: 'Post the comment', slack: 'Send the reply', command: 'Run it for me' }

const ofAction = (action: OrchestratorAction, index: number): LeadAsk => {
  const [tone, state] = ACTION[action.status]
  const open = action.status === 'proposed' || action.status === 'failed'
  const isCommand = action.kind === 'command'
  const kept = isCommand && keptForOwner(action.text)
  const go = action.status === 'failed' ? 'Try again' : action.kind === 'state' ? `Move to ${action.state}` : GO[action.kind]
  return {
    id: `action:${index}`,
    index,
    title: titleOf(action),
    tone,
    state,
    text: isCommand ? '' : action.text,
    ...(isCommand ? { code: `cd ${action.cwd}\n${action.text}` } : {}),
    ...(kept ? { note: 'Only you may run this command' } : action.detail ? { note: action.detail } : {}),
    ...(action.thread ? { href: action.thread } : {}),
    ...(action.status === 'started' && action.jobId ? { watch: action.jobId } : {}),
    ...(action.output === undefined ? {} : { output: { label: `Output · ${action.exitCode === null || action.exitCode === undefined ? 'stopped' : (action.exitCode === 0 ? 'it worked' : `it failed with code ${action.exitCode}`)}`, text: action.output || '(nothing printed)', open: action.status === 'failed' } }),
    buttons: open ? [{ label: 'Skip', do: 'skip' }, ...(kept ? [] : [{ label: go, do: 'run' as const, primary: true, ...(isCommand ? { sure: 'Run it as you now?' } : {}) }])] : [],
  }
}

const HANDOFF: Record<Handoff['state'], [Tone, string]> = { proposed: ['you', 'not sent'], sent: ['moving', 'sent, working…'], answered: ['done', 'answered'], failed: ['stopped', 'failed'] }

const ofHandoff = (handoff: Handoff, index: number, busy: boolean): LeadAsk => {
  const [tone, state] = HANDOFF[handoff.state]
  const relay = (handoff.state === 'answered' || handoff.state === 'failed') && !handoff.relayed && Boolean(handoff.answer)
  return {
    id: `handoff:${index}`,
    index,
    title: `For Claude on #${handoff.number}`,
    tone,
    state: handoff.relayed ? 'answered, Claude on the project has it' : state,
    text: handoff.text,
    ...(handoff.answer ? { answer: handoff.answer } : {}),
    buttons: [
      ...(handoff.state === 'proposed' || handoff.state === 'failed' ? [{ label: handoff.state === 'failed' ? 'Send again' : `Send to #${handoff.number}`, do: 'send' as const, primary: true }] : []),
      ...(relay ? [{ label: 'Give the answer to Claude on the project', do: 'relay' as const, disabled: busy }] : []),
    ],
  }
}

// What the lead may not do by itself stands under its answer, each with its own click.
export const leadAsks = (message: Pick<OrchestratorMessage, 'actions' | 'handoffs'>, busy: boolean): LeadAsk[] => [...(message.handoffs ?? []).map((handoff, index) => ofHandoff(handoff, index, busy)), ...(message.actions ?? []).map(ofAction)]

// A command is never part of "Do all": you read each one first.
export const openAsks = (message: Pick<OrchestratorMessage, 'actions'>): number[] => (message.actions ?? []).flatMap((action, index) => (action.status === 'proposed' && action.kind !== 'command' ? [index] : []))
