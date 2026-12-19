import { firstSentence } from '../../lib/firstSentence'
import type { WorkMessage } from '../../work/work'
import type { TaskReport } from '../../work/task'
import type { ChildStage, StackRow } from '../itemTypes'
import { prHref } from '../stage'

export type PrRow = Pick<StackRow, 'kind' | 'number' | 'href'> & { status: string; draft?: boolean }
export type PrState = 'open' | 'draft' | 'merged' | 'closed'
export interface PrLink {
  label: string
  href: string
  state: PrState
}

const PAST_SHIP: ReadonlySet<ChildStage> = new Set(['verify', 'close', 'done'])
const OPEN_LINKS = 4

const prRowsOf = (rows: readonly PrRow[]) => rows.filter((row) => row.kind === 'pr' && row.number !== null)
const stateOf = (row: PrRow): PrState => (row.status === 'merged' ? 'merged' : row.status === 'closed' ? 'closed' : row.draft ? 'draft' : 'open')

// What a run said at its end earns the big card only when it asks for Matan or is the result itself.
// Every other report, a build or a round of upkeep on its PRs alike, is one line that opens; once the PRs are merged it is history.
export type ReportShape = 'card' | 'last-run' | 'history'

export const reportShape = (report: Pick<TaskReport, 'status' | 'prUrl'>, item: { stage: ChildStage; rows: readonly PrRow[] } | null): ReportShape => {
  if (report.status !== 'done') return 'card'
  const prs = prRowsOf(item?.rows ?? [])
  if (prs.length === 0 && !report.prUrl) return 'card'
  if (item && PAST_SHIP.has(item.stage) && prs.length > 0 && prs.every((row) => row.status === 'merged')) return 'history'
  return 'last-run'
}

const hrefOfUrl = (url: string) => {
  const found = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(url)
  return found ? { href: prHref({ repo: found[1], number: Number(found[2]) }), label: `#${found[2]}` } : null
}

// The PRs of the item that still need something come first; merged and closed ones wait behind "+N merged".
export const reportPrLinks = (prUrl: string | null, rows: readonly PrRow[]): { open: PrLink[]; done: PrLink[] } => {
  const prs = prRowsOf(rows)
  if (prs.length === 0) {
    const only = prUrl ? hrefOfUrl(prUrl) : null
    return { open: only ? [{ ...only, state: 'open' }] : [], done: [] }
  }
  const links = prs.filter((row) => row.href).map((row) => ({ label: `#${row.number}`, href: row.href ?? '', state: stateOf(row) }))
  return { open: links.filter((link) => link.state === 'open' || link.state === 'draft'), done: links.filter((link) => link.state === 'merged' || link.state === 'closed') }
}

export const shownLinks = (links: readonly PrLink[], all: boolean): { shown: PrLink[]; hidden: number } => (all || links.length <= OPEN_LINKS + 1 ? { shown: [...links], hidden: 0 } : { shown: links.slice(0, OPEN_LINKS), hidden: links.length - OPEN_LINKS })

export const reportWrittenAt = (messages: readonly Pick<WorkMessage, 'role' | 'at' | 'step' | 'failed'>[]): string | null => messages.findLast((message) => message.role === 'claude' && message.step === 'task-run' && !message.failed)?.at ?? null

export const reportDay = (at: string): string => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

export const buildReportTitle = (at: string | null): string => (at ? `Build report · ${reportDay(at)}` : 'Build report')

export const reportHeading = (status: TaskReport['status'], at: string | null): string => {
  const word = status === 'waiting' ? 'So far' : 'Report'
  return status === 'done' && at ? `${word} · ${reportDay(at)}` : word
}

export const lastRunLine = (summary: string, at: string | null): string => ['Last run', at ? reportDay(at) : '', firstSentence(summary)].filter(Boolean).join(' · ')
