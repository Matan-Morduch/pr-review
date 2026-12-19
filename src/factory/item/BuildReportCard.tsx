import { useState } from 'react'
import { MarkdownDoc } from '../../components/Markdown'
import type { TaskReport } from '../../work/task'
import type { WorkMessage } from '../../work/work'
import type { ChildStage } from '../itemTypes'
import { buildReportTitle, lastRunLine, type PrLink, type PrRow, reportHeading, reportPrLinks, reportShape, reportWrittenAt, shownLinks } from './buildReport'
import './buildReport.css'

interface Props {
  report: TaskReport
  messages: readonly Pick<WorkMessage, 'role' | 'at' | 'step' | 'failed'>[]
  // Not known yet (a page still loading the item): treated as PRs on their way.
  item: { stage: ChildStage; rows: readonly PrRow[] } | null
  // Where the caller puts it: the card or the one line up top, the history fold further down. Each slot renders only its own case.
  slot: 'main' | 'history'
}

const STATE_WORD: Record<PrLink['state'], string> = { open: 'open', draft: 'draft', merged: 'merged', closed: 'closed' }

const PrLinks = ({ open, done }: { open: PrLink[]; done: PrLink[] }) => {
  const [all, setAll] = useState(false)
  const [old, setOld] = useState(false)
  const { shown, hidden } = shownLinks(open, all)
  if (open.length === 0 && done.length === 0) return null
  const link = (pr: PrLink) => (
    <a key={pr.href} className={`sf-report-pr ${pr.state}`} href={pr.href} title={`${pr.label} · ${STATE_WORD[pr.state]}`}>
      {pr.label}
    </a>
  )
  return (
    <div className="sf-report-prs" aria-label="Pull requests">
      {shown.map(link)}
      {hidden > 0 && (
        <button type="button" className="sf-report-more" data-repeat onClick={() => setAll(true)}>
          +{hidden} more
        </button>
      )}
      {old && done.map(link)}
      {done.length > 0 && (
        <button type="button" className="sf-report-more" data-repeat aria-expanded={old} onClick={() => setOld(!old)}>
          {old ? 'Hide merged' : `+${done.length} merged`}
        </button>
      )}
    </div>
  )
}

// The one place that shows what a Claude run said at its end, so no page can skip the rule:
// the card only when it waits for Matan, is stuck, or is the outcome; else one line that opens; once the PRs are merged, history.
export const BuildReportCard = ({ report, messages, item, slot }: Props) => {
  const shape = reportShape(report, item)
  if ((shape === 'history') !== (slot === 'history')) return null
  const writtenAt = reportWrittenAt(messages)
  const links = reportPrLinks(report.prUrl, item?.rows ?? [])
  const body = (
    <>
      <MarkdownDoc text={report.summary} />
      {report.tested && <div className="sf-row-detail">Tested: {report.tested}</div>}
      {report.logs && <div className="sf-row-detail">Production logs: {report.logs}</div>}
      {report.ticket && (
        <a href={`https://linear.app/sayanchor/issue/${report.ticket}`} target="_blank" rel="noreferrer">
          {report.ticket}
        </a>
      )}
    </>
  )
  if (shape !== 'card')
    return (
      <details className="sf-report-line" aria-label={shape === 'history' ? 'Build report' : 'Last run'}>
        <summary className="sf-muted">{shape === 'history' ? buildReportTitle(writtenAt) : lastRunLine(report.summary, writtenAt)}</summary>
        {shape === 'last-run' && <PrLinks {...links} />}
        {body}
      </details>
    )
  return (
    <section className="sf-card sf-report" aria-label="Report">
      <h3 className="sf-report-head">{reportHeading(report.status, writtenAt)}</h3>
      <PrLinks {...links} />
      {body}
    </section>
  )
}
