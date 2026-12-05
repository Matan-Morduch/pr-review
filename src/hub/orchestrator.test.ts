import { describe, expect, it } from 'vitest'
import type { HubPr, HubProject } from './hub'
import { modelNow, ORCHESTRATOR_FALLBACK, ORCHESTRATOR_MODEL, orchestratorPrompt, parseHandoffs, ranOut, relayText } from './orchestrator'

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

  it('ends with the message', () => {
    expect(promptWith(false).endsWith('Message from Matan:\nWhat is next?')).toBe(true)
  })
})

describe('ranOut', () => {
  it('recognises a usage limit', () => {
    expect(ranOut('Claude usage limit reached. Your limit will reset at 3pm.')).toBe(true)
  })

  it('recognises an overloaded model', () => {
    expect(ranOut('API Error: 529 Overloaded')).toBe(true)
  })

  it('does not take an ordinary failure for running out', () => {
    expect(ranOut('fatal: not a git repository')).toBe(false)
  })
})

describe('modelNow', () => {
  const now = Date.parse('2026-12-02T10:00:00.000Z')

  it('uses the main model by default', () => {
    expect(modelNow(null, now)).toBe(ORCHESTRATOR_MODEL)
  })

  it('stays on the fallback while the main model is marked as out', () => {
    expect(modelNow('2026-12-02T10:30:00.000Z', now)).toBe(ORCHESTRATOR_FALLBACK)
  })

  it('goes back to the main model once that time has passed', () => {
    expect(modelNow('2026-12-02T09:30:00.000Z', now)).toBe(ORCHESTRATOR_MODEL)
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
