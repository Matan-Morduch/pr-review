import type { WorkMessage } from '../../work/work'
import type { TaskReport } from '../../work/task'
import type { ChildStage, StackRow } from '../itemTypes'
import { prHref } from '../stage'

type PrRow = Pick<StackRow, 'kind' | 'number' | 'href'> & { status: string }

const PAST_SHIP: ReadonlySet<ChildStage> = new Set(['verify', 'close', 'done'])

const prRowsOf = (rows: readonly PrRow[]) => rows.filter((row) => row.kind === 'pr' && row.number !== null)

// What the build session said at its end describes its PRs as they were then; once they are merged it is history.
export const buildReportPlace = (status: TaskReport['status'], stage: ChildStage, rows: readonly PrRow[]): 'main' | 'history' => {
  const prs = prRowsOf(rows)
  return status === 'done' && PAST_SHIP.has(stage) && prs.length > 0 && prs.every((row) => row.status === 'merged') ? 'history' : 'main'
}

const hrefOfUrl = (url: string) => {
  const found = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(url)
  return found ? prHref({ repo: found[1], number: Number(found[2]) }) : url
}

export const reportPrLinks = (prUrl: string | null, rows: readonly PrRow[]): { label: string; href: string }[] => {
  const prs = prRowsOf(rows)
  if (prs.length > 1) return prs.map((row) => ({ label: `#${row.number}`, href: row.href ?? '' })).filter((link) => link.href)
  const href = prs[0]?.href ?? (prUrl ? hrefOfUrl(prUrl) : null)
  return href ? [{ label: 'Open the PR', href }] : []
}

export const reportWrittenAt = (messages: readonly Pick<WorkMessage, 'role' | 'at' | 'step' | 'failed'>[]): string | null => messages.findLast((message) => message.role === 'claude' && message.step === 'task-run' && !message.failed)?.at ?? null

export const reportDay = (at: string): string => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

export const buildReportTitle = (at: string | null): string => (at ? `Build report · ${reportDay(at)}` : 'Build report')
