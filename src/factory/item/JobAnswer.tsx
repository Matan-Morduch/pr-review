import type { JobView } from '../../api'
import { MarkdownDoc } from '../../components/Markdown'
import { jobMedia } from '../../hub/devtest'
import { JOB_TITLE, readableAnswer } from '../../hub/jobs'
import { MediaStrip } from '../../hub/MediaViewer'
import { timeAgo } from '../../lib/time'
import { Btn, Sheet } from '../ui/kit'
import './reading.css'

export const JobAnswer = ({ job, onClose }: { job: JobView | null; onClose: () => void }) => (
  <Sheet title={job ? JOB_TITLE[job.kind] : 'The answer'} wide onClose={onClose} actions={<Btn onClick={onClose}>Done</Btn>}>
    {job ? (
      <>
        <span className="sf-muted">{[job.subject, timeAgo(job.finishedAt ?? job.createdAt)].filter(Boolean).join(' · ')}</span>
        <div className="sf-reading-page">
          <MediaStrip jobId={job.id} media={jobMedia(job.result)} />
          <MarkdownDoc text={readableAnswer(job.answer ?? '') || 'No answer.'} />
        </div>
      </>
    ) : (
      <span className="sf-muted">This answer is too old: the app keeps the last 200 of a project.</span>
    )}
  </Sheet>
)
