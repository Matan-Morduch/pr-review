import { formatDuration, useElapsed } from '../lib/duration'
import { timeAgo } from '../lib/time'
import { toStatus } from '../review/prompts'
import { STATUS_LABEL } from '../review/threads'
import type { Review } from '../review/useReview'
import { ActionButton } from './ActionButton'
import { ClaudeText } from './Markdown'

interface Props {
  review: Review
  headSha: string
  compact?: boolean
  onReadReplies: () => void
  onConsole: () => void
  onGenerate: () => unknown
}

const countByStatus = (statuses: string[]) => {
  const counts = new Map<string, number>()
  for (const status of statuses) counts.set(status, (counts.get(status) ?? 0) + 1)
  return [...counts].map(([status, count]) => `${count} ${status.toLowerCase()}`).join(' · ')
}

export const ReviewStatus = ({ review, headSha, compact = false, onReadReplies, onConsole, onGenerate }: Props) => {
  const { run, busy, lastCycle, sections } = review
  const elapsed = useElapsed(busy ? (run?.startedAt ?? null) : null)
  const latest = run?.events.filter((event) => event.t === 'tool').slice(-1)[0]?.text
  if (busy && run?.kind === 'review') {
    return (
      <div className={`review-status review-status-working${compact ? ' review-status-compact' : ''}`}>
        <div className="review-status-title">
          <span className="spinner" />
          Claude is working through your review · {formatDuration(elapsed)}
        </div>
        {!compact && <div className="muted">It changes the code, runs the tests, pushes, then answers each comment. This page updates by itself when it is done.</div>}
        {latest && <div className="muted review-status-tool">{latest}</div>}
        <button className="link-button" onClick={onConsole}>
          Watch in the console
        </button>
      </div>
    )
  }
  const held = review.held
  const waiting = review.cycle?.comments.length ?? 0
  if (held && waiting > 0) {
    return (
      <div className={`review-status review-status-held${compact ? ' review-status-compact' : ''}`}>
        <div className="review-status-title">
          {review.holdChecking && <span className="spinner" />}
          Review is waiting: someone is working on this branch
        </div>
        <div>
          {held.by === 'claude' ? 'Claude found the checkout busy' : 'The checkout is busy'}: {held.reason}. Nothing was changed.
        </div>
        <div className="muted">
          Your {waiting} comment{waiting === 1 ? ' is' : 's are'} kept as written. The app server checks every 2 minutes, also with this page closed, and sends the review by
          itself once the checkout is free. Claude then first looks at what changed in the meantime: requests that still fit are done, and for one that no
          longer fits it asks you instead of guessing.
        </div>
        <div className="muted">
          Waiting since {timeAgo(held.since)}
          {review.holdCheckedAt && ` · last checked ${timeAgo(review.holdCheckedAt)}`}
        </div>
        <div className="review-status-actions">
          <ActionButton className="btn btn-primary" onClick={() => review.sendReview()} disabled={busy || review.holdChecking}>
            {review.holdChecking ? 'Checking…' : 'Check now'}
          </ActionButton>
          <ActionButton className="btn" onClick={() => review.sendReview({ skipCheck: true })} disabled={busy || review.holdChecking} title="Send to Claude without the app's own check. Claude still checks and holds back if the checkout is busy.">
            Send anyway
          </ActionButton>
          <button className="btn" onClick={review.cancelHold} title="Stop the automatic retries. Your comments stay; Send review works as usual.">
            Stop waiting
          </button>
        </div>
      </div>
    )
  }
  if (!lastCycle?.finishedAt || sections) return null
  const replies = lastCycle.replies.map((reply) => STATUS_LABEL[toStatus(reply.status)])
  const pushed = headSha !== lastCycle.headSha
  const ordering = busy && run?.kind === 'order'
  return (
    <div className={`review-status review-status-done${compact ? ' review-status-compact' : ''}`}>
      <div className="review-status-title">
        Claude finished cycle {lastCycle.number} · {timeAgo(lastCycle.finishedAt)}
      </div>
      <div className="muted">
        {replies.length} of {lastCycle.comments.length} comments answered{replies.length > 0 && `: ${countByStatus(replies)}`}
        {pushed ? ' · new commits pushed' : ' · no new commits'}
      </div>
      {!compact && lastCycle.summary && <ClaudeText text={lastCycle.summary} />}
      <div className="review-status-actions">
        <button className="btn btn-primary" onClick={onReadReplies}>
          Read the replies
        </button>
        {!ordering && pushed && (
          <ActionButton className="btn" onClick={onGenerate} disabled={busy || !review.state.target}>
            Order the changes for review
          </ActionButton>
        )}
        {ordering && <span className="muted">Ordering what changed — progress is in the sidebar.</span>}
      </div>
    </div>
  )
}
