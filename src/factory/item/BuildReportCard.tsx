import { useState } from 'react'
import { MarkdownDoc } from '../../components/Markdown'
import type { TaskReport } from '../../work/task'
import type { WorkMessage } from '../../work/work'
import { type PrLink, type PrRow, reportHeading, reportPrLinks, reportWrittenAt, showsReport, shownLinks } from './buildReport'
import './buildReport.css'

interface Props {
  report: TaskReport
  messages: readonly Pick<WorkMessage, 'role' | 'at' | 'step' | 'failed'>[]
  // Not known yet (a page still loading the item): only the report's own PR is known.
  item: { rows: readonly PrRow[] } | null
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
// only a report that waits for the owner, is stuck, or is the result of a task with no PR is shown; any other renders nothing.
export const BuildReportCard = ({ report, messages, item }: Props) => {
  const rows = item?.rows ?? []
  if (!showsReport(report, rows)) return null
  return (
    <section className="sf-card sf-report" aria-label="Report">
      <h3 className="sf-report-head">{reportHeading(report.status, reportWrittenAt(messages))}</h3>
      <PrLinks {...reportPrLinks(report.prUrl, rows)} />
      <MarkdownDoc text={report.summary} />
      {report.tested && <div className="sf-row-detail">Tested: {report.tested}</div>}
      {report.logs && <div className="sf-row-detail">Production logs: {report.logs}</div>}
      {report.ticket && (
        <a href={`https://linear.app/sayanchor/issue/${report.ticket}`} target="_blank" rel="noreferrer">
          {report.ticket}
        </a>
      )}
    </section>
  )
}
