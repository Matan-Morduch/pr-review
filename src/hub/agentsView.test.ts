import { describe, expect, it } from 'vitest'
import { agentCounts, describeRun } from './agentsView'

describe('agent counts for the drawer', () => {
  it('counts working, failed and waiting on you apart', () => {
    const agent = (state: string, needsYou = false, seen = false) => ({ state, needsYou, seen }) as never
    expect(agentCounts([agent('running'), agent('queued'), agent('failed'), agent('failed', true, true), agent('done', true), agent('done'), agent('stopped')])).toEqual({ working: 2, failed: 1, needsYou: 1 })
  })
})

describe('naming a Claude run that is not a job', () => {
  const works = { 'w-0af72a5f502b': 'Billing skipped due to price increase' }

  it('a work step names the work item and opens its page', () => {
    expect(describeRun('work:w-0af72a5f502b', 'work:investigate', works)).toEqual({ title: 'Look for the cause', subject: 'Billing skipped due to price increase', href: '?work=w-0af72a5f502b', ticket: null })
  })

  it('a PR run names the PR and opens its console', () => {
    expect(describeRun('anchor-g/mono#14023', 'chat', works)).toEqual({ title: 'Answering your message', subject: '#14023', href: '?pr=anchor-g%2Fmono%2314023&tab=console', ticket: null })
  })

  it('the orchestrator and the alert read have their own names', () => {
    expect(describeRun('work:w-abc123', 'orchestrator', works).title).toBe('Claude on the project')
    expect(describeRun('btw:pr:anchor-g/mono#14023', 'btw', works)).toEqual({ title: 'Your question', subject: '#14023', href: '?pr=anchor-g%2Fmono%2314023&tab=console', ticket: null })
    expect(describeRun('btw:orchestrator:ANCR-1', 'btw', works).title).toBe('Your question')
    expect(describeRun('orchestrator:ancr-8052', 'orchestrator', works)).toEqual({ title: 'Claude on the project', subject: 'ANCR-8052', href: '?project=ANCR-8052', ticket: 'ANCR-8052' })
    expect(describeRun('order-try:anchor-g/mono#14023', 'order', works)).toMatchObject({ title: 'Try of the review rules', subject: '#14023' })
    expect(describeRun('work-alerts', 'work-alerts', works).title).toBe('Read the alert channels')
  })
})

describe('agents you do not follow', () => {
  it('leaves out the Slack comparisons and the improvement collection', async () => {
    const { shownAgents } = await import('./agentsView')
    const kinds = ['spec-sync', 'improvements', 'build', 'research', 'work:investigate', 'chat']
    expect(shownAgents(kinds.map((kind) => ({ kind }))).map((agent) => agent.kind)).toEqual(['build', 'research', 'work:investigate', 'chat'])
  })
})

describe('naming an explain run', () => {
  it('links to the PR it explains', () => {
    expect(describeRun('explain:anchor-g/mono#14023', 'explain', {})).toEqual({ title: 'Explaining a change', subject: '#14023', href: '?pr=anchor-g%2Fmono%2314023&tab=console', ticket: null })
  })
})
