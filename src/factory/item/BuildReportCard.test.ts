import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test, vi } from 'vitest'
import type { TaskReport } from '../../work/task'
import { BuildReportCard } from './BuildReportCard'

vi.mock('../../components/Markdown', () => ({ MarkdownDoc: ({ text }: { text: string }) => createElement('p', null, text) }))

const report: TaskReport = { status: 'done', summary: 'I split it into a 2-PR draft stack. Both are drafts; nothing was merged.', waitingFor: '', tested: 'go test ./...', logs: 'nothing new', prUrl: 'https://github.com/anchor-g/mono/pull/15433', ticket: null }
const messages = [{ role: 'claude' as const, text: 'Pushed.', at: '2026-12-18T12:00:00Z', step: 'task-run' as const }]
const pr = (number: number, status: string, draft = false) => ({ kind: 'pr' as const, number, status, draft, href: `?pr=anchor-g%2Fmono%23${number}` })
const merged = { stage: 'verify' as const, rows: [pr(15433, 'merged'), pr(15434, 'merged')] }
const open = { stage: 'review' as const, rows: [pr(15433, 'review'), pr(15434, 'waiting', true)] }
const render = (props: Parameters<typeof BuildReportCard>[0]) => renderToStaticMarkup(createElement(BuildReportCard, props))

test('a finished report about PRs renders nothing, open or merged', () => {
  expect(render({ report, messages, item: open })).toBe('')
  expect(render({ report, messages, item: merged })).toBe('')
  expect(render({ report, messages, item: null })).toBe('')
})

test('a report that waits for you is the card, its heading on one line, with its PRs and their state', () => {
  const card = render({ report: { ...report, status: 'waiting' }, messages, item: open })
  expect(card).toContain('aria-label="Report"')
  expect(card).toContain('<h3 class="sf-report-head">So far</h3>')
  expect(card).toContain('class="sf-report-pr open"')
  expect(card).toContain('class="sf-report-pr draft"')
  expect(card).toContain('Production logs: nothing new')
})

test('a long list shows four open PRs and the rest behind counts', () => {
  const rows = [...Array.from({ length: 7 }, (_, at) => pr(14850 + at, 'ready', true)), pr(14800, 'merged'), pr(14801, 'merged')]
  const card = render({ report: { ...report, status: 'blocked' }, messages, item: { rows } })
  expect(card.match(/class="sf-report-pr /g)?.length).toBe(4)
  expect(card).toContain('+3 more')
  expect(card).toContain('+2 merged')
})

test('a task that ended without a PR keeps its result as the card, dated', () => {
  const card = render({ report: { ...report, prUrl: null }, messages, item: { rows: [] } })
  expect(card).toContain('<h3 class="sf-report-head">Report · Dec 18</h3>')
  expect(card).not.toContain('sf-report-prs')
})
