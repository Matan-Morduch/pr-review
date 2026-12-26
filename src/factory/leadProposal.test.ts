import { describe, expect, it } from 'vitest'
import { proposalWords } from './leadProposal'

const nameOf = (id: string) => ({ 'ANCR-2': 'Return emails' })[id] ?? ''
const push = { kind: 'command' as const, ticket: '', why: 'Update the four open draft PR branches to the rebased versions.', text: 'git push --atomic --force-with-lease=s4:8dc6d70' }

describe('what Claude proposes', () => {
  it('a command is told by what it is for, never by its text', () => {
    expect(proposalWords([push], nameOf)).toEqual({ title: 'Update the four open draft PR branches to the rebased versions', detail: 'a command that runs as you, read it first' })
    expect(proposalWords([{ ...push, why: '' }], nameOf).title).toBe('Run a command on your machine')
  })
  it('names the ticket, and gives the reason', () => {
    expect(proposalWords([{ kind: 'state', ticket: 'ANCR-2', state: 'Done', text: 'All PRs\nmerged.' }], nameOf)).toEqual({ title: 'Move "Return emails" to Done', detail: 'All PRs merged' })
    expect(proposalWords([{ kind: 'agent', ticket: 'ANCR-3', text: 'Do it' }], nameOf).title).toBe('Let another Claude work on "ANCR-3"')
  })
  it('several: the first in the title, the others below', () =>
    expect(proposalWords([{ kind: 'comment', ticket: 'ANCR-2', text: 'x' }, push, { kind: 'slack', ticket: '', text: 'y' }], nameOf)).toEqual({ title: 'Comment on "Return emails" in Linear and 2 more', detail: 'Update the four open draft PR branches to the rebased versions · Post a reply in Slack' }))
})
