import { MarkdownDoc } from '../../components/Markdown'
import { parseDevtest } from '../../hub/devtest'
import { readableAnswer } from '../../hub/jobs'
import { MediaStrip } from '../../hub/MediaViewer'
import { Row } from '../ui/kit'

export const DevtestDetails = ({ jobId, result, answer }: { jobId: string; result: Record<string, unknown> | null; answer: string }) => {
  const report = parseDevtest(result)
  if (!report) return null
  return (
    <>
      {report.cases.length > 0 && (
        <details open>
          <summary>Test cases ({report.cases.length === report.passed + report.failed ? report.cases.length : `${report.cases.length} of ${report.passed + report.failed} listed`})</summary>
          <ul className="sf-group">
            {report.cases.map((entry) => (
              <Row key={entry.id} tone={entry.passed ? 'done' : 'stopped'} title={entry.title} detail={[entry.id, entry.passed ? 'passed' : 'failed', entry.note].filter(Boolean).join(' · ')} why={entry.media.length > 0 && <MediaStrip jobId={jobId} media={entry.media} limit={4} />} />
            ))}
          </ul>
        </details>
      )}
      {(report.setup || answer) && (
        <details>
          <summary className="sf-muted">Setup and Claude's full answer</summary>
          {report.setup && <MarkdownDoc text={report.setup} />}
          {answer && <MarkdownDoc text={readableAnswer(answer)} />}
        </details>
      )}
    </>
  )
}
