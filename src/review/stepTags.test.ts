import { describe, expect, it } from 'vitest'
import { parsePatch } from '../lib/diff'
import { keptOrder, mergePlacement } from './orderCheck'
import { orderPrompt } from './prompts'
import { assignSections, parsePlan } from './sections'

const answer = (sections: unknown[]) => `\`\`\`json\n${JSON.stringify({ sections })}\n\`\`\``
const diffs = new Map([['a.go', parsePatch('@@ -0,0 +1,3 @@\n+one\n+two\n+three')]])
const range = (start: number, end = start) => ({ path: 'a.go', start, end })

describe('the tag of a step', () => {
  it('is kept from the answer to the saved step', () => {
    const plans = parsePlan(answer([{ id: 'a', tag: 'logic', title: 'A', ranges: [range(1)] }, { id: 'b', tag: 'mechanical', title: 'B', ranges: [range(2, 3)] }]))
    expect(assignSections(plans, diffs, {}, null).map((step) => step.tag)).toEqual(['logic', 'mechanical'])
  })
  it('is left out for an order made before tags, and for a tag nobody knows', () => {
    const plans = parsePlan(answer([{ id: 'a', title: 'A', ranges: [range(1)] }, { id: 'b', tag: 'boring', title: 'B', ranges: [range(2, 3)] }]))
    for (const step of assignSections(plans, diffs, {}, null)) expect('tag' in step).toBe(false)
  })
  it('survives new lines, and changes when Claude says so for a step that got some', () => {
    const steps = assignSections(parsePlan(answer([{ id: 'a', tag: 'mechanical', title: 'A', ranges: [range(1)] }, { id: 'b', tag: 'plumbing', title: 'B', ranges: [range(2, 3)] }])), diffs, {}, null)
    const { plans } = keptOrder(steps, diffs, {}, {})
    expect(plans.map((plan) => plan.tag)).toEqual(['mechanical', 'plumbing'])
    const merged = mergePlacement(plans, answer([{ id: 's1', tag: 'logic', ranges: [range(4)] }, { id: 's2', tag: 'logic', ranges: [] }, { id: 'n1', after: 's2', tag: 'plumbing', title: 'N', ranges: [range(5)] }]))
    expect(merged.map((plan) => plan.tag)).toEqual(['logic', 'plumbing', 'plumbing'])
  })
  it('is asked for', () => {
    const pr = { repo: 'a/b', number: 1, title: 't', baseRef: 'm', headRef: 'h', headSha: 's', worktree: '/w' }
    expect(orderPrompt(pr, [], 1, 'rules')).toContain('"tag":"logic"')
    expect(orderPrompt(pr, [], 1, 'rules', 'types')).toContain('"tag":"logic"')
  })
})
