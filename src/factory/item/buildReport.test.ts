import { expect, test } from 'vitest'
import { buildReportPlace, buildReportTitle, reportDay, reportPrLinks, reportWrittenAt } from './buildReport'

const pr = (number: number, status: string, href: string | null = `?pr=anchor-g%2Fmono%23${number}`) => ({ kind: 'pr' as const, number, status, href })
const merged = [pr(15433, 'merged'), pr(15434, 'merged')]
const open = [pr(15433, 'open'), pr(15434, 'open')]

test('a finished build report is history once every PR is merged and the item is past Ship', () => {
  for (const stage of ['verify', 'close', 'done'] as const) expect(buildReportPlace('done', stage, merged)).toBe('history')
})

test('the report stays the main card while its PRs are still on their way', () => {
  expect(buildReportPlace('done', 'review', open)).toBe('main')
  expect(buildReportPlace('done', 'ship', merged)).toBe('main')
  expect(buildReportPlace('done', 'verify', [pr(15433, 'merged'), pr(15434, 'open')])).toBe('main')
})

test('a task that ended without a PR keeps its report: it is the outcome', () => {
  expect(buildReportPlace('done', 'done', [])).toBe('main')
  expect(buildReportPlace('done', 'verify', [{ kind: 'slice', number: null, status: 'slice', href: null }])).toBe('main')
})

test('a report that waits for you or is stuck is the current state, whatever the stage', () => {
  expect(buildReportPlace('waiting', 'verify', merged)).toBe('main')
  expect(buildReportPlace('blocked', 'close', merged)).toBe('main')
})

test('two PRs get a link each instead of one ambiguous button', () => {
  expect(reportPrLinks('https://github.com/anchor-g/mono/pull/15433', open)).toEqual([
    { label: '#15433', href: '?pr=anchor-g%2Fmono%2315433' },
    { label: '#15434', href: '?pr=anchor-g%2Fmono%2315434' },
  ])
})

test('one PR keeps the plain button, from the stack when known, else from the report', () => {
  expect(reportPrLinks('https://github.com/anchor-g/mono/pull/15433', [pr(15433, 'open')])).toEqual([{ label: 'Open the PR', href: '?pr=anchor-g%2Fmono%2315433' }])
  expect(reportPrLinks('https://github.com/anchor-g/mono/pull/14700', [])).toEqual([{ label: 'Open the PR', href: '?pr=anchor-g%2Fmono%2314700' }])
  expect(reportPrLinks(null, [])).toEqual([])
})

test('the report was written by the last finished task run', () => {
  const messages = [
    { role: 'claude' as const, text: 'Planned.', at: '2026-12-16T10:00:00Z', step: 'task-plan' as const },
    { role: 'claude' as const, text: 'Pushed.', at: '2026-12-18T12:00:00Z', step: 'task-run' as const },
    { role: 'claude' as const, text: 'Stopped.', at: '2026-12-19T09:00:00Z', step: 'task-run' as const, failed: true },
    { role: 'me' as const, text: 'Thanks', at: '2026-12-19T10:00:00Z', step: 'task-run' as const },
  ]
  expect(reportWrittenAt(messages)).toBe('2026-12-18T12:00:00Z')
  expect(reportWrittenAt([])).toBeNull()
})

test('the past report says when it was written', () => {
  expect(buildReportTitle('2026-12-18T12:00:00Z')).toBe('Build report · Dec 18')
  expect(buildReportTitle(null)).toBe('Build report')
  expect(reportDay('2026-12-18T12:00:00Z')).toBe('Dec 18')
})
