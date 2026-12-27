import { describe, expect, it } from 'vitest'
import type { HubPr, HubProject } from './hub'
import { ACTION_RULE, commandResultText, orchestratorPrompt, parseActions, parseHandoffs, relayText, runsByItself } from './orchestrator'

const pr = (number: number, change: Partial<HubPr> = {}): HubPr => ({
  repo: 'acme/shop',
  number,
  title: `Change ${number}`,
  url: '',
  author: 'me',
  state: 'open',
  draft: false,
  baseRef: 'master',
  headRef: `branch-${number}`,
  headSha: 'abc',
  additions: 1,
  deletions: 0,
  mergedAt: null,
  tickets: ['SHOP-2'],
  parent: null,
  status: 'review',
  detail: '',
  behindParent: false,
  hasSession: false,
  ...change,
})

const project: HubProject = {
  ticket: 'SHOP-1',
  title: 'Checkout rewrite',
  teamPrs: [],
  url: '',
  tickets: [{ id: 'SHOP-2', title: 'Cart totals', state: 'In Progress', stateType: 'started', url: '', prs: [7] }],
  prs: [pr(7, { draft: true }), pr(8, { behindParent: true })],
  error: null,
}

const promptWith = (first: boolean) =>
  orchestratorPrompt({ first, project, machine: 'homebox', sessionOf: (number) => (number === 7 ? 'aaaa1111' : null), at: '2026-12-02T10:00:00.000Z', message: 'What is next?' })

describe('orchestratorPrompt', () => {
  it('opens the conversation with the role and its limits', () => {
    expect(promptWith(true)).toContain('You are the orchestrator of project SHOP-1 ("Checkout rewrite")')
    expect(promptWith(true)).toContain('You do not write, change, commit or push code.')
  })

  it('carries the improvement requests when there are any, before the message', () => {
    const prompt = orchestratorPrompt({ first: false, project, machine: 'homebox', sessionOf: () => null, at: '2026-12-02T10:00:00.000Z', message: 'What is next?', improvements: '<improvement-requests count="1">' })
    expect(prompt.indexOf('<improvement-requests')).toBeGreaterThan(prompt.indexOf('</project-state>'))
    expect(prompt.indexOf('<improvement-requests')).toBeLessThan(prompt.indexOf('Message from Matan'))
    expect(promptWith(false)).not.toContain('improvement-requests')
  })

  it('gives the lead its own role: it changes code through workers and never merges', () => {
    const prompt = orchestratorPrompt({ first: true, lead: true, project, machine: 'dev-vm', sessionOf: () => null, at: '2026-12-02T10:00:00.000Z', message: 'Review is next.' })
    expect(prompt).toContain('From now on you are also the lead of project SHOP-1 ("Checkout rewrite")')
    expect(prompt).toContain('Code changes to your stack go to workers (subagents) in your build worktree')
    expect(prompt).toContain('You never merge pull requests and never close them. Matan does that.')
    expect(prompt).not.toContain('You do not write, change, commit or push code.')
  })

  it('does not repeat the role on later messages', () => {
    expect(promptWith(false)).not.toContain('You are the orchestrator')
  })

  it('carries the tickets and every PR with its state on each message', () => {
    const prompt = promptWith(false)
    expect(prompt).toContain('- SHOP-2 [In Progress] Cart totals')
    expect(prompt).toContain('- #7 [draft, review: review] Change 7 | branch-7 -> master | SHOP-2 | session aaaa1111')
    expect(prompt).toContain('- #8 [open, review: review] Change 8 | branch-8 -> master | SHOP-2 | behind its parent | no session')
  })

  it('tells on every message how to hand work to a PR session', () => {
    expect(promptWith(false)).toContain('<send-to-pr number="123">')
  })

  it('tells on every message how to ask Matan a question, and lists the ones still open before the message', () => {
    expect(promptWith(false)).toContain('<ask-matan ticket="ANCR-123" recommend="A">')
    expect(promptWith(false)).toContain('<question-settled ticket="ANCR-123">')
    const prompt = orchestratorPrompt({ first: false, project, machine: 'homebox', sessionOf: () => null, at: '2026-12-02T10:00:00.000Z', message: 'What is next?', questions: 'Questions you asked Matan that he has not answered yet' })
    expect(prompt.indexOf('Questions you asked Matan')).toBeGreaterThan(prompt.indexOf('</project-state>'))
    expect(prompt.indexOf('Questions you asked Matan')).toBeLessThan(prompt.indexOf('Message from Matan'))
  })

  it('ends with the message', () => {
    expect(promptWith(false).endsWith('Message from Matan:\nWhat is next?')).toBe(true)
  })
})


describe('parseHandoffs', () => {
  it('takes the messages for PR sessions out of the answer', () => {
    const parsed = parseHandoffs('Two things to do.\n\n<send-to-pr number="7">Rebase onto master and push.</send-to-pr>\n<send-to-pr number="8">\nFix the failing test in cart_test.go.\n</send-to-pr>')
    expect(parsed.text).toBe('Two things to do.')
    expect(parsed.handoffs).toEqual([
      { number: 7, text: 'Rebase onto master and push.', state: 'proposed' },
      { number: 8, text: 'Fix the failing test in cart_test.go.', state: 'proposed' },
    ])
  })

  it('leaves an answer without hand-offs as it is', () => {
    expect(parseHandoffs('Nothing to hand over.')).toEqual({ text: 'Nothing to hand over.', handoffs: [] })
  })

  it('drops an empty hand-off', () => {
    expect(parseHandoffs('Done. <send-to-pr number="7">  </send-to-pr>').handoffs).toEqual([])
  })
})

describe('relayText', () => {
  it('names the PR the answer comes from', () => {
    expect(relayText(7, false, 'Rebased and pushed.')).toBe('Answer from the session of #7 (carried back by the app):\n\nRebased and pushed.')
    expect(relayText(7, true, '')).toBe('The session of #7 failed (carried back by the app):\n\nNo answer.')
  })
})

describe('a PR session writing to the orchestrator', () => {
  it('every message to a PR session in a project says how to reach its orchestrator', async () => {
    const { withOrchestratorRule } = await import('./orchestrator')
    const prompt = withOrchestratorRule('Remove the read fallback.', 'ANCR-8052')
    expect(prompt.startsWith('Remove the read fallback.')).toBe(true)
    expect(prompt).toContain('<send-to-orchestrator>')
    expect(prompt).toContain('ANCR-8052')
  })

  it('finds the messages for the orchestrator in an answer and leaves the rest as text', async () => {
    const { splitToOrchestrator } = await import('./orchestrator')
    const answer = 'Done with the fallback.\n<send-to-orchestrator>Please plan a stacked PR for reading from the new field.</send-to-orchestrator>\nThat is all.'
    expect(splitToOrchestrator(answer)).toEqual({ text: 'Done with the fallback.\n\nThat is all.', messages: ['Please plan a stacked PR for reading from the new field.'] })
    expect(splitToOrchestrator('Plain answer').messages).toEqual([])
  })

  it('tells the orchestrator which PR session wrote', async () => {
    const { fromPrText } = await import('./orchestrator')
    expect(fromPrText(14023, 'Plan a stacked PR.')).toBe('Message from the Claude session of #14023 (carried by the app):\n\nPlan a stacked PR.')
  })
})

describe('orchestrator actions', () => {
  it('takes ticket state changes and new agents out of the answer', async () => {
    const { parseActions } = await import('./orchestrator')
    const answer = 'Closing the merged ones.\n\n<set-ticket-state ticket="ANCR-8229" state="Done">all PRs merged</set-ticket-state>\n<start-agent ticket="ANCR-8231">Audit the payments interfaces and open a draft PR.</start-agent>\n<start-agent ticket="ANCR-1">   </start-agent>'
    expect(parseActions(answer)).toEqual({
      text: 'Closing the merged ones.',
      actions: [
        { kind: 'state', ticket: 'ANCR-8229', state: 'Done', text: 'all PRs merged', status: 'proposed' },
        { kind: 'agent', ticket: 'ANCR-8231', text: 'Audit the payments interfaces and open a draft PR.', status: 'proposed' },
      ],
    })
  })

  it('reads a Linear comment and a Slack reply as actions that wait for Matan', async () => {
    const { parseActions, runsByItself } = await import('./orchestrator')
    const answer =
      'Here they are.\n\n<linear-comment ticket="ANCR-8876">Done. Negative bills are refused now.</linear-comment>\n<slack-reply thread="https://anchor-billing.slack.com/archives/C0601301CJV/p1796595143116609">ANCR-8876 is done</slack-reply>\n<slack-reply thread="https://evil.example.com/x">no</slack-reply>'
    const { text, actions } = parseActions(answer)
    expect(text).toBe('Here they are.')
    expect(actions).toEqual([
      { kind: 'comment', ticket: 'ANCR-8876', text: 'Done. Negative bills are refused now.', status: 'proposed' },
      { kind: 'slack', ticket: '', thread: 'https://anchor-billing.slack.com/archives/C0601301CJV/p1796595143116609', text: 'ANCR-8876 is done', status: 'proposed' },
    ])
    expect(actions.map(runsByItself)).toEqual([false, false])
    expect(runsByItself({ kind: 'state', ticket: 'ANCR-1', state: 'In Progress', text: '', status: 'proposed' })).toBe(true)
  })

  it('waits for a click before closing a ticket, whatever the case of the state', async () => {
    const { runsByItself } = await import('./orchestrator')
    const move = (state: string) => runsByItself({ kind: 'state', ticket: 'ANCR-1', state, text: '', status: 'proposed' })
    expect(['Done', 'canceled', 'Cancelled', 'Duplicate', ' done '].map(move)).toEqual([false, false, false, false, false])
    expect(['Ready for QA', 'In Review'].map(move)).toEqual([true, true])
  })

  it('hands an approved Slack reply back word for word', async () => {
    const { slackPostText } = await import('./orchestrator')
    const text = slackPostText('https://anchor-billing.slack.com/archives/C1/p1', 'Exact words')
    expect(text).toContain('Matan clicked Send')
    expect(text).toContain('https://anchor-billing.slack.com/archives/C1/p1')
    expect(text).toContain('Exact words')
    expect(text).toContain('once')
  })

  it('tells the orchestrator how to ask for them', async () => {
    const { projectState } = await import('./orchestrator')
    const state = projectState({ ticket: 'ANCR-1', title: 'x', url: '', tickets: [], prs: [] } as never, 'dev-vm', () => null, 'now')
    expect(state).toContain('<set-ticket-state ticket=')
    expect(state).toContain('<linear-comment ticket=')
    expect(state).toContain('<slack-reply thread=')
    expect(state).toContain('<start-agent ticket=')
  })
})

describe('commands Matan runs from the app', () => {
  const answer = 'Only you may re-key the baseline.\n<run-as-you cwd="/home/m/mono-wt/ancr-7518" why="Re-keys the 59 moved entries in go/lint-ratchet.json">.reviews/ancr-7518/rekey-remaining.sh; echo "exit=$?"\ngit diff --stat go/lint-ratchet.json</run-as-you>'

  it('reads a run-as-you block as a command that waits for a click', () => {
    const { text, actions } = parseActions(answer)
    expect(text).toBe('Only you may re-key the baseline.')
    expect(actions).toEqual([
      { kind: 'command', ticket: '', cwd: '/home/m/mono-wt/ancr-7518', why: 'Re-keys the 59 moved entries in go/lint-ratchet.json', text: '.reviews/ancr-7518/rekey-remaining.sh; echo "exit=$?"\ngit diff --stat go/lint-ratchet.json', status: 'proposed' },
    ])
    expect(runsByItself(actions[0])).toBe(false)
  })

  it('ignores a block without an absolute folder or a command', () => {
    expect(parseActions('<run-as-you cwd="mono" why="x">ls</run-as-you>').actions).toEqual([])
    expect(parseActions('<run-as-you cwd="/a" why="x">  </run-as-you>').actions).toEqual([])
  })

  it('tells the orchestrator what came out', () => {
    expect(commandResultText('/a', 'ls', 0, 'x.go\n')).toBe('Matan ran this in /a from the app:\n\n```\nls\n```\n\nIt exited with 0. Output (the last part when long):\n\n```\nx.go\n```')
  })

  it('teaches the block and that the app has no ! shortcut', () => {
    expect(ACTION_RULE()).toContain('<run-as-you cwd=')
    expect(ACTION_RULE()).toContain('never ask Matan to use a terminal')
  })
})
