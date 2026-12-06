import { describe, expect, it } from 'vitest'
import { bugOutcome, devtestBadges, type DevtestJob, isTestRepo, parseDevtest, scoreLine, ticketRequest } from './devtest'

const job = (over: Partial<DevtestJob>): DevtestJob => ({ id: 'j', ticket: 'ANCR-1', kind: 'devtest', subject: 'ANCR-1', state: 'done', seen: false, finishedAt: '2026-12-06T10:00:00Z', result: null, ...over })

describe('parseDevtest', () => {
  it('reads cases, bugs and questions, and keeps an old answer that only has detail', () => {
    const report = parseDevtest({
      passed: 12,
      failed: 1,
      cases: [{ id: 'TC-013', title: 'Schedule a negative bill', passed: false, note: 'accepted' }],
      bugs: [{ title: 'Negative scheduled bill accepted', area: 'backend', sure: true, detail: 'old text' }, { title: '' }],
      questions: ['Should it block?', ''],
    })
    expect(report).toMatchObject({ passed: 12, failed: 1, cases: [{ id: 'TC-013', passed: false, note: 'accepted' }], bugs: [{ area: 'backend', sure: true, today: 'old text' }], questions: ['Should it block?'] })
    expect(scoreLine(report!)).toBe('12 of 13 passed · 1 bug · 1 question')
  })

  it('counts the cases when the totals are missing', () => {
    expect(parseDevtest({ cases: [{ passed: true }, { passed: false }] })).toMatchObject({ passed: 1, failed: 1, cases: [{ id: 'TC-001' }, { id: 'TC-002' }] })
  })
})

describe('devtestBadges', () => {
  it('shows the latest project-wide run: running, then the score until it is seen', () => {
    expect(devtestBadges([job({ state: 'running' })])).toEqual({ 'ANCR-1': { state: 'running', text: 'Dev testing' } })
    expect(devtestBadges([job({ result: { passed: 3, failed: 1, bugs: [{ title: 'x' }] } })])).toEqual({ 'ANCR-1': { state: 'bugs', text: 'Dev test 3/4 · 1 bug' } })
    expect(devtestBadges([job({ result: { passed: 3, failed: 0 }, seen: true })])).toEqual({})
    expect(devtestBadges([job({ subject: 'ANCR-2', state: 'running' })])).toEqual({})
  })
})

describe('bugOutcome', () => {
  const bug = { title: 'Broken', area: 'backend' as const, sure: true, today: '1. click', expected: 'blocked', evidence: '' }
  it('follows the ticket job of the bug', () => {
    const request = ticketRequest(bug, 'fix')
    expect(request.input.detail).toBe('What happens today:\n1. click\n\nWhat should happen:\nblocked')
    expect(bugOutcome('Broken', [], [])).toEqual({ state: 'none' })
    expect(bugOutcome('Broken', ['Broken'], [])).toEqual({ state: 'dismissed' })
    expect(bugOutcome('Broken', [], [{ ...request, state: 'running', result: null }])).toEqual({ state: 'creating' })
    expect(bugOutcome('Broken', [], [{ ...request, state: 'done', result: { id: 'ANCR-9', url: 'u' } }])).toEqual({ state: 'created', id: 'ANCR-9', url: 'u', then: 'fix' })
  })
})

it('isTestRepo matches only the playwright repo', () => {
  expect(isTestRepo('anchor-g/playwright-e2e')).toBe(true)
  expect(isTestRepo('anchor-g/mono')).toBe(false)
})
