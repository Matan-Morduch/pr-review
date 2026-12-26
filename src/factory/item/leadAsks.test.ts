import { describe, expect, it } from 'vitest'
import type { OrchestratorAction, OrchestratorMessage } from '../../hub/orchestrator'
import { leadAsks, openAsks } from './leadAsks'

const action = (over: Partial<OrchestratorAction>): OrchestratorAction => ({ kind: 'state', ticket: 'ANCR-1', state: 'Done', text: 'It is on demo', status: 'proposed', ...over })
const message = (over: Partial<OrchestratorMessage>): OrchestratorMessage => ({ role: 'claude', text: 'Here is what I would do.', at: '2026-12-13T10:00:00.000Z', ...over })
const labels = (over: Partial<OrchestratorMessage>, busy = false) => leadAsks(message(over), busy)[0].buttons.map((button) => button.label)

describe('what the lead asks for in its answer', () => {
  it('is empty for an answer without proposals', () => {
    expect(leadAsks(message({}), false)).toEqual([])
  })

  it('names the ticket, the thread or the reason of each proposal', () => {
    const asks = leadAsks(
      message({
        actions: [
          action({}),
          action({ kind: 'agent', ticket: 'ANCR-2', text: 'Build the page' }),
          action({ kind: 'comment', ticket: 'ANCR-3', text: 'Shipped.' }),
          action({ kind: 'slack', ticket: '', thread: 'https://a.slack.com/archives/C1/p1', text: 'Fixed now.' }),
          action({ kind: 'command', ticket: '', cwd: '/repo', why: 'accepts a lint rule', text: 'yarn rule' }),
        ],
      }),
      false,
    )
    expect(asks.map((ask) => ask.title)).toEqual(['Move ANCR-1 to Done', 'Start another Claude for ANCR-2', 'Comment on ANCR-3 in Linear', 'Reply in the Slack thread', 'Run as you: accepts a lint rule'])
    expect(asks.map((ask) => ask.buttons.at(-1)?.label)).toEqual(['Move to Done', 'Start another Claude', 'Post the comment', 'Send the reply', 'Run it for me'])
    expect(asks[3].href).toBe('https://a.slack.com/archives/C1/p1')
    expect(asks[4].code).toBe('cd /repo\nyarn rule')
  })

  it('offers another try after a failure, and nothing once it is done or skipped', () => {
    expect(labels({ actions: [action({ status: 'failed', detail: 'Linear said no' })] })).toEqual(['Skip', 'Try again'])
    expect(labels({ actions: [action({ status: 'done' })] })).toEqual([])
    expect(labels({ actions: [action({ status: 'skipped' })] })).toEqual([])
  })

  it('never offers to run a command the repo keeps for you', () => {
    const asks = leadAsks(message({ actions: [action({ kind: 'command', cwd: '/repo', why: 'the baseline', text: 'yarn update-baseline' })] }), false)
    expect(asks[0].buttons.map((button) => button.label)).toEqual(['Skip'])
    expect(asks[0].note).toBe('Only you may run this command')
  })

  it('leads to the agent it started and shows what a command printed', () => {
    expect(leadAsks(message({ actions: [action({ kind: 'agent', status: 'started', jobId: 'j1' })] }), false)[0].watch).toBe('j1')
    const ran = leadAsks(message({ actions: [action({ kind: 'command', cwd: '/repo', text: 'false', status: 'failed', exitCode: 1, output: 'no' })] }), false)[0]
    expect(ran.output).toEqual({ label: 'Output · it failed with code 1', text: 'no', open: true })
  })

  it('sends a message to the session of a PR, and gives its answer back to the lead when the lead is free', () => {
    const handoff = { number: 14737, text: 'Why was the email test skipped?' }
    expect(labels({ handoffs: [{ ...handoff, state: 'proposed' }] })).toEqual(['Send to #14737'])
    expect(labels({ handoffs: [{ ...handoff, state: 'failed' }] })).toEqual(['Send again'])
    expect(labels({ handoffs: [{ ...handoff, state: 'sent' }] })).toEqual([])
    const answered = { handoffs: [{ ...handoff, state: 'answered' as const, answer: 'It needs the mailbox' }] }
    expect(labels(answered)).toEqual(['Give the answer to Claude on the project'])
    expect(leadAsks(message(answered), true)[0].buttons[0].disabled).toBe(true)
    expect(labels({ handoffs: [{ ...handoff, state: 'answered', answer: 'It needs the mailbox', relayed: true }] })).toEqual([])
  })

  it('does all open ones in one click, except the commands', () => {
    const actions = [action({}), action({ kind: 'command', cwd: '/repo', text: 'yarn rule' }), action({ kind: 'comment' }), action({ status: 'done' })]
    expect(openAsks(message({ actions }))).toEqual([0, 2])
  })
})
