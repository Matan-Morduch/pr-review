import { expect, test } from 'vitest'
import { buildReportTitle, lastRunLine, reportDay, reportHeading, reportPrLinks, reportShape, reportWrittenAt, shownLinks } from './buildReport'

const pr = (number: number, status: string, draft = false) => ({ kind: 'pr' as const, number, status, draft, href: `?pr=anchor-g%2Fmono%23${number}` })
const merged = [pr(15433, 'merged'), pr(15434, 'merged')]
const open = [pr(15433, 'review'), pr(15434, 'ready', true)]
const done = { status: 'done' as const, prUrl: 'https://github.com/anchor-g/mono/pull/15433' }

test('a finished report is history once every PR is merged and the item is past Ship', () => {
  for (const stage of ['verify', 'close', 'done'] as const) expect(reportShape(done, { stage, rows: merged })).toBe('history')
})

test('a finished report about PRs still on their way is one line, not the main card', () => {
  expect(reportShape(done, { stage: 'review', rows: open })).toBe('last-run')
  expect(reportShape(done, { stage: 'ship', rows: merged })).toBe('last-run')
  expect(reportShape(done, { stage: 'verify', rows: [pr(15433, 'merged'), pr(15434, 'review')] })).toBe('last-run')
  expect(reportShape(done, null)).toBe('last-run')
})

test('a task that ended without a PR keeps its report as the card: it is the outcome', () => {
  expect(reportShape({ status: 'done', prUrl: null }, { stage: 'done', rows: [] })).toBe('card')
  expect(reportShape({ status: 'done', prUrl: null }, { stage: 'verify', rows: [{ kind: 'slice', number: null, status: 'slice', href: null }] })).toBe('card')
})

test('a report that waits for you or is stuck is the card, whatever the stage', () => {
  expect(reportShape({ ...done, status: 'waiting' }, { stage: 'verify', rows: merged })).toBe('card')
  expect(reportShape({ ...done, status: 'blocked' }, { stage: 'close', rows: merged })).toBe('card')
})

test('the links are the PRs still open, each with its state; merged and closed ones wait behind', () => {
  const links = reportPrLinks(done.prUrl, [pr(11657, 'review'), pr(14856, 'ready', true), pr(14800, 'merged'), pr(14801, 'closed')])
  expect(links.open).toEqual([
    { label: '#11657', href: '?pr=anchor-g%2Fmono%2311657', state: 'open' },
    { label: '#14856', href: '?pr=anchor-g%2Fmono%2314856', state: 'draft' },
  ])
  expect(links.done.map((link) => `${link.label} ${link.state}`)).toEqual(['#14800 merged', '#14801 closed'])
})

test('without a stack the report names its own PR', () => {
  expect(reportPrLinks('https://github.com/anchor-g/mono/pull/14700', [])).toEqual({ open: [{ label: '#14700', href: '?pr=anchor-g%2Fmono%2314700', state: 'open' }], done: [] })
  expect(reportPrLinks(null, [])).toEqual({ open: [], done: [] })
})

test('a long list shows four and counts the rest; five or fewer show whole', () => {
  const many = Array.from({ length: 11 }, (_, at) => ({ label: `#${at}`, href: `?pr=${at}`, state: 'open' as const }))
  expect(shownLinks(many, false)).toEqual({ shown: many.slice(0, 4), hidden: 7 })
  expect(shownLinks(many, true)).toEqual({ shown: many, hidden: 0 })
  expect(shownLinks(many.slice(0, 5), false)).toEqual({ shown: many.slice(0, 5), hidden: 0 })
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

test('headings say when, on one line', () => {
  expect(buildReportTitle('2026-12-18T12:00:00Z')).toBe('Build report · Dec 18')
  expect(buildReportTitle(null)).toBe('Build report')
  expect(reportDay('2026-12-18T12:00:00Z')).toBe('Dec 18')
  expect(reportHeading('done', '2026-12-15T12:00:00Z')).toBe('Report · Dec 15')
  expect(reportHeading('waiting', '2026-12-15T12:00:00Z')).toBe('So far')
  expect(reportHeading('blocked', null)).toBe('Report')
  expect(lastRunLine('I merged master into #14860 (ANCR-9365) and pushed normally. The only conflict was in the rule doc.', '2026-12-15T12:00:00Z')).toBe('Last run · Dec 15 · I merged master into #14860 (ANCR-9365) and pushed normally.')
})
