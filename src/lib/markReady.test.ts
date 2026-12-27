import { describe, expect, it } from 'vitest'
import { orchestratorPrompt } from '../hub/orchestrator'
import type { HubProject } from '../hub/hub'
import { askPrompt, launchPrompt, prForkPrompt, SAFETY, taskContinuePrompt, taskRunPrompt } from '../work/prompts'
import { MARK_READY_RULE, READY_WHEN_ASKED, withReadyRule } from './runPolicy'

const project = { ticket: 'SHOP-1', title: 'Checkout rewrite', prs: [], tickets: [] } as unknown as HubProject
const slice = (id: string) => ({ id, title: `Title ${id}`, lane: 'go', dependsOn: [], tasks: 1, summary: '' })

describe('runs where Matan types the request may mark a pull request ready when he asks', () => {
  it('a PR chat message carries the rule, other runs of the PR do not', () => {
    expect(withReadyRule('chat', 'flip the pr')).toBe(`flip the pr\n\n(From the PR review app: ${READY_WHEN_ASKED()})`)
    for (const kind of ['review', 'restack', 'ask:12', 'reply:12', 'order']) expect(withReadyRule(kind, 'flip the pr')).toBe('flip the pr')
  })

  it('the rule says when, replaces an earlier never and keeps merging blocked', () => {
    expect(READY_WHEN_ASKED()).toContain('Mark a pull request ready for review only when Matan asks for it in this conversation.')
    expect(READY_WHEN_ASKED()).toContain('Merging stays blocked.')
  })

  it('a work item message from Matan carries it, for every kind of work', () => {
    for (const prompt of [askPrompt('flip it', '', null), askPrompt('flip it', '', null, true), askPrompt('flip it', '', null, false, true), askPrompt('flip it', '', '/idea.md')]) expect(prompt).toContain(READY_WHEN_ASKED())
  })

  it('a task run carries it in place of never', () => {
    for (const prompt of [taskRunPrompt([{ id: 's1', title: 'Push', detail: '', asksFirst: true }], ''), taskContinuePrompt('Push?', '')]) {
      expect(prompt).toContain(READY_WHEN_ASKED())
      expect(prompt).not.toContain('never mark one ready')
      expect(prompt).toContain('Never merge a pull request')
    }
  })

  it('a PR session forked from the lead never merges or closes and marks ready only when asked', () => {
    const prompt = prForkPrompt({ number: 7, title: 'x', headRef: 'a', baseRef: 'b' }, 'SHOP-1')
    expect(prompt).toContain('- Never merge or close a pull request.')
    expect(prompt).toContain(MARK_READY_RULE())
  })

  it('the lead marks ready only when asked and still never merges', () => {
    const prompt = orchestratorPrompt({ first: true, lead: true, project, machine: 'dev-vm', sessionOf: () => null, at: '2026-12-02T10:00:00.000Z', message: 'hi' })
    expect(prompt).toContain('You never merge pull requests and never close them. Matan does that.')
    expect(prompt).toContain(MARK_READY_RULE())
  })

  it('a herdr session the lead opens is told to mark ready only when Matan asks', () => {
    expect(launchPrompt([slice('S1'), slice('S2')], 'stacked', 2, 'SHOP-1', [], true)).toContain('that it never merges a pull request and marks one ready for review only when Matan asks for it in its own conversation')
  })
})

describe('automatic runs keep never marking ready', () => {
  it('the build lead, every work step intro and the plain orchestrator', () => {
    for (const mode of ['stacked', 'subagents', 'herdr'] as const) expect(launchPrompt([slice('S1')], mode, 2, 'SHOP-1')).toContain('never mark a pull request ready')
    expect(launchPrompt([slice('S1')], 'stacked', 2, 'SHOP-1', [], true)).toContain('Never merge and never mark a pull request ready.')
    expect(SAFETY()).toContain('never mark one ready for review')
    expect(orchestratorPrompt({ first: true, project, machine: 'dev-vm', sessionOf: () => null, at: '2026-12-02T10:00:00.000Z', message: 'hi' })).not.toContain(MARK_READY_RULE())
  })
})
