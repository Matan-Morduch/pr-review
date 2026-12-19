import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// On 19 Dec 2026 a merged feature still showed its build report ("Both are drafts; nothing was merged") as the main card.
// BuildReportCard decides when a report is history; a page that reads the report's words itself skips that rule.
const OWNER = 'factory/item/BuildReportCard.tsx'
const FIELDS = 'summary|tested|logs|prUrl'
const SRC = path.resolve(import.meta.dirname, '../..')
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((file) => file.replaceAll(path.sep, '/'))
  .filter((file) => file.endsWith('.tsx') && file !== OWNER)
const read = (file: string) => readFileSync(path.join(SRC, file), 'utf8')

const reportFieldUses = (tsx: string): string[] => [
  ...[...tsx.matchAll(new RegExp(`\\b[\\w.?]*\\breport\\??\\.(?:${FIELDS})\\b`, 'g'))].map(([use]) => use),
  ...[...tsx.matchAll(/\{([^{}]*)\}\s*=\s*[\w.?]*\breport\b/g)].filter(([, names]) => new RegExp(`\\b(?:${FIELDS})\\b`).test(names)).map(([use]) => use),
]

describe('a run report is shown only through BuildReportCard', () => {
  it('no other component reads its summary, tests, logs or PR', () => {
    const found = files.flatMap((file) => reportFieldUses(read(file)).map((use) => `${file}: ${use}`))
    expect(found, 'use BuildReportCard so merged items hide stale reports').toEqual([])
  })

  it('finds a direct read and leaves other fields and other reports alone', () => {
    expect(reportFieldUses('<p>{task.report.summary}</p><i>{report?.logs}</i><b>{work.task?.report?.prUrl}</b>')).toEqual(['task.report.summary', 'report?.logs', 'work.task?.report?.prUrl'])
    expect(reportFieldUses('const { summary, tested } = task.report')).toEqual(['{ summary, tested } = task.report'])
    expect(reportFieldUses('<p>{report.waitingFor}</p><p>{report.passed}</p><p>{fix.summary}</p><p>{job.summary}</p><p>{reportSummary}</p>')).toEqual([])
    expect(reportFieldUses('const { waitingFor } = report')).toEqual([])
  })
})
