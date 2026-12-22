import { describe, expect, it } from 'vitest'
import { bugMedia, bugOutcome, devtestBadges, isShortFormat, jobMedia, type DevtestJob, isTestRepo, parseDevtest, scoreLine, shownTestPr, ticketRequest } from './devtest'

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
  const bug = { title: 'Broken', summary: '', area: 'backend' as const, sure: true, steps: [], today: '1. click', expected: 'blocked', actual: '', why: '', dev: '', media: [] }
  it('follows the ticket job of the bug', () => {
    const request = ticketRequest(bug, 'fix')
    expect(request.input.detail).toBe('**Steps to reproduce:**\n\n1. click\n\n**Actual result:**\n(see the steps)\n\n**Expected result:**\nblocked')
    expect(bugOutcome('Broken', [], [])).toEqual({ state: 'none' })
    expect(bugOutcome('Broken', ['Broken'], [])).toEqual({ state: 'dismissed' })
    expect(bugOutcome('Broken', [], [{ ...request, state: 'running', result: null }])).toEqual({ state: 'creating' })
    expect(bugOutcome('Broken', [], [{ ...request, state: 'done', result: { id: 'ANCR-9', url: 'u' } }])).toEqual({ state: 'created', id: 'ANCR-9', url: 'u', then: 'fix' })
  })

  // ANCR-5737: the 80th character of the title was a space, the server stored the subject trimmed, and the row never found its ticket.
  it('finds the ticket job when the cut title ends in a space, as the server stores the subject trimmed', () => {
    const title = "[E2E] A client who replaced their own bank is told their bank 'can no longer be used'"
    const request = ticketRequest({ ...bug, title })
    expect(request.subject).toBe("[E2E] A client who replaced their own bank is told their bank 'can no longer be")
    const stored = { ...request, subject: request.subject.trim().slice(0, 120), state: 'done' as const, result: { id: 'ANCR-9959', url: 'u' } }
    expect(bugOutcome(title, [], [stored])).toEqual({ state: 'created', id: 'ANCR-9959', url: 'u', then: '' })
  })
})

it('of the playwright repo a project shows only its feature E2E suites, never a dev test branch', () => {
  expect(shownTestPr('anchor-g/playwright-e2e', 'qa/ancr-2713-team-contacts')).toBe(true)
  expect(shownTestPr('anchor-g/playwright-e2e', 'devtest/ANCR-2713')).toBe(false)
  expect(shownTestPr('anchor-g/mono', 'devtest/x')).toBe(true)
})

it('isTestRepo matches only the playwright repo', () => {
  expect(isTestRepo('anchor-g/playwright-e2e')).toBe(true)
  expect(isTestRepo('anchor-g/mono')).toBe(false)
})

describe('media', () => {
  it('keeps only safe file names, and gathers the pictures of a bug from its steps', () => {
    const report = parseDevtest({
      video: 'full-run.webm',
      bugs: [{ title: 'B', summary: 'Short', media: [{ file: 'a.png', caption: 'the error' }, { file: '../etc/passwd' }], steps: [{ text: 'Click Schedule', media: 'b.png' }, { text: 'See it', media: 'a.png' }, { text: '' }] }],
    })!
    expect(report.video).toBe('full-run.webm')
    expect(report.bugs[0].steps).toEqual([{ text: 'Click Schedule', media: 'b.png' }, { text: 'See it', media: 'a.png' }])
    expect(bugMedia(report.bugs[0])).toEqual([{ file: 'a.png', caption: 'the error' }, { file: 'b.png', caption: 'Click Schedule' }])
    expect(isShortFormat(report)).toBe(true)
    expect(isShortFormat(parseDevtest({ bugs: [{ title: 'old', detail: 'long' }] })!)).toBe(false)
  })

  it('passes the pictures to the ticket job as paths on the machine', () => {
    const report = parseDevtest({ bugs: [{ title: 'B', summary: 'Short', media: [{ file: 'a.png', caption: 'the error' }] }] })!
    expect(ticketRequest(report.bugs[0], 'fix', 'job-1').input.media).toBe('~/pr-review-media/job-1/a.png (the error)')
  })
})

it('jobMedia gathers the pictures, case videos and the full run of any job', () => {
  expect(jobMedia({ media: [{ file: 'a.png', caption: 'x' }], cases: [{ media: [{ file: 'tc-1.webm' }] }], video: 'run.webm' })).toEqual([
    { file: 'a.png', caption: 'x' },
    { file: 'tc-1.webm', caption: '' },
    { file: 'run.webm', caption: 'The full run' },
  ])
})

it('writes a bug ticket like a QA report: steps to reproduce, actual, expected, developer notes folded', () => {
  const bug = parseDevtest({ bugs: [{ title: 'B', summary: 'Short.', steps: [{ text: 'Create a proposal with a past effective date' }, { text: 'Accept it' }], actual: 'Exact dates', expected: 'Relative text', why: 'The date is worked out from today.', dev: 'calc.ts' }] })!.bugs[0]
  expect(ticketRequest(bug).input.detail).toBe('Short.\n\n**Steps to reproduce:**\n\n1. Create a proposal with a past effective date\n2. Accept it\n\n**Actual result:**\nExact dates\n\n**Expected result:**\nRelative text\n\n**Why it happens:**\nThe date is worked out from today.\n\n+++ For developers\n\ncalc.ts\n\n+++')
})

it('passes your context for the ticket along', () => {
  const bug = parseDevtest({ bugs: [{ title: 'B', summary: 'S' }] })!.bugs[0]
  expect(ticketRequest(bug, 'none', undefined, 'Reported by Ironwood').input.note).toBe('Reported by Ironwood')
  expect(ticketRequest(bug, 'none').input.note).toBeUndefined()
})
