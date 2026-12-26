import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { orchestratorRuleFor, sidePromptFor } from '../hub/orchestrator'
import { sidePrompt } from '../work/prompts'
import type { Btw } from '../lib/useBtw'
import type { ChatMessage } from '../review/types'

const sent = vi.hoisted(() => ({ calls: [] as unknown[][] }))
vi.mock('../api', async (load) => ({
  ...(await load<typeof import('../api')>()),
  sendFromPr: async (...args: unknown[]) => {
    sent.calls.push(args)
    return { sent: ['15306:done'] }
  },
}))

// DOMPurify needs a browser; the text itself is what the tests read.
vi.mock('./Markdown', () => ({ ClaudeText: ({ text }: { text: string }) => createElement('div', { className: 'md' }, text) }))
vi.mock('./ClaudeAnswer', () => ({ ClaudeAnswer: ({ text }: { text: string }) => createElement('div', { className: 'md' }, text) }))

const { answerDraft, sendAnswer, ToOrchestratorProvider, toOrchestratorOf } = await import('./ToOrchestrator')
const { ChatLine } = await import('./Comments')
const { BtwPanel } = await import('./BtwPanel')

const ANSWER = 'Here is the request for the orchestrator.\n\n<send-to-orchestrator>Plan a stacked PR for the invited role.</send-to-orchestrator>'
const claude: ChatMessage = { role: 'claude', text: ANSWER, at: '2026-12-17T10:00:00.000Z' }
const plain: ChatMessage = { role: 'claude', text: 'Here is the request for the orchestrator, ready for you to send:\n\nPlan it.', at: '2026-12-17T10:00:00.000Z' }

const project = (ticket: string | null) => toOrchestratorOf({ ticket, name: 'Portal access', pr: 15306, sent: [], onSent: () => undefined })
const within = (ticket: string | null | undefined, child: ReactNode) => renderToStaticMarkup(ticket === undefined ? child : createElement(ToOrchestratorProvider, { value: project(ticket) }, child))
const btw = (answer: string): Btw => ({ entries: [{ id: 'b1', question: 'why?', answer, status: 'done', at: '2026-12-17T10:00:00.000Z' }], error: null }) as unknown as Btw

beforeEach(() => {
  sent.calls = []
})

describe('which PR conversations get the orchestrator rule', () => {
  it('covers the Claude tab, line questions, comment replies and questions to the session', () => {
    for (const kind of ['chat', 'ask:0', 'ask:12', 'reply:3']) expect(orchestratorRuleFor(kind)).toBe(true)
    for (const kind of ['review', 'order', 'restack', 'explain:a|b.ts', 'fields:Foo']) expect(orchestratorRuleFor(kind)).toBe(false)
  })

  it('gives side questions of a project PR the rule, and others none', () => {
    const asked = sidePrompt('Why this role?')
    expect(sidePromptFor(asked, 'ANCR-2713')).toContain('<send-to-orchestrator>')
    expect(sidePromptFor(asked, 'ANCR-2713')).toContain('ANCR-2713')
    expect(sidePromptFor(asked, null)).toBe(asked)
  })
})

describe('a thread answer of a project PR', () => {
  it('shows the block as a card with the Send button, not as raw text', () => {
    const html = within('ANCR-2713', createElement(ChatLine, { entry: claude, about: 'ask:4' }))
    expect(html).toContain('to-orchestrator')
    expect(html).toContain('Send to Claude on the project')
    expect(html).toContain('Plan a stacked PR for the invited role.')
    expect(html).not.toContain('send-to-orchestrator&gt;')
  })

  it('offers a quiet Send to orchestrator link on any Claude answer', () => {
    const html = within('ANCR-2713', createElement(ChatLine, { entry: plain, about: 'ask:4' }))
    expect(html).toContain('Tell Claude on the project')
    expect(html).not.toContain('class="to-orchestrator"')
  })

  it('shows the card as sent once it was sent', () => {
    const to = toOrchestratorOf({ ticket: 'ANCR-2713', name: '', pr: 15306, sent: ['15306:Plan a stacked PR for the invited role.'], onSent: () => undefined })
    const html = renderToStaticMarkup(createElement(ToOrchestratorProvider, { value: to }, createElement(ChatLine, { entry: claude, about: 'ask:4' })))
    expect(html).toContain('Sent')
    expect(html).not.toContain('Send to Claude on the project')
  })

  it('shows neither card nor link when the PR has no project', () => {
    for (const ticket of [null, undefined]) {
      const html = within(ticket, createElement(ChatLine, { entry: claude, about: 'ask:4' }))
      expect(html).not.toContain('class="to-orchestrator"')
      expect(html).not.toContain('Tell Claude on the project')
      expect(html).not.toContain('Send to Claude on the project')
    }
  })

  it('never offers it on your own messages', () => {
    const html = within('ANCR-2713', createElement(ChatLine, { entry: { ...plain, role: 'me' }, about: 'ask:4' }))
    expect(html).not.toContain('Tell Claude on the project')
  })
})

describe('a side answer of a project PR', () => {
  it('shows the block as a card and the link', () => {
    const html = within('ANCR-2713', createElement(BtwPanel, { btw: btw(ANSWER) }))
    expect(html).toContain('Send to Claude on the project')
    expect(html).toContain('Tell Claude on the project')
  })

  it('shows neither outside a project', () => {
    const html = within(undefined, createElement(BtwPanel, { btw: btw(ANSWER) }))
    expect(html).not.toContain('Tell Claude on the project')
    expect(html).not.toContain('Send to Claude on the project')
  })
})

describe('the fallback composer', () => {
  it('starts from the answer without its blocks', () => {
    expect(answerDraft(ANSWER)).toBe('Here is the request for the orchestrator.')
    expect(answerDraft(plain.text)).toBe(plain.text)
  })

  it('sends the edited text through /orchestrator/from-pr with the PR number', async () => {
    const lists: string[][] = []
    const to = toOrchestratorOf({ ticket: 'ANCR-2713', name: '', pr: 15306, sent: [], onSent: (next) => lists.push(next) })
    await sendAnswer(to, '  Plan it, edited.  ')
    expect(sent.calls).toEqual([['ANCR-2713', 15306, 'Plan it, edited.']])
    expect(lists).toEqual([['15306:done']])
  })

  it('sends nothing empty, and nothing without a project', async () => {
    await sendAnswer(project('ANCR-2713'), '   ')
    await sendAnswer(project(null), 'Plan it.')
    expect(sent.calls).toEqual([])
  })
})
