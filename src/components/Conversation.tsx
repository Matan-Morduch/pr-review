import { CheckIcon, CommentIcon, DotFillIcon, EyeIcon, FileDiffIcon, GitCommitIcon } from '@primer/octicons-react'
import { memo, type ReactNode, useMemo } from 'react'
import type { PrData } from '../api'
import { parsePatch } from '../lib/diff'
import { timeAgo } from '../lib/time'
import type { Actor, ReviewState, Thread, TimelineItem } from '../lib/timeline'
import { CodeLine } from './FileDiff'
import { Markdown } from './Markdown'
import { useHighlighted } from './useHighlighted'

interface Props {
  data: PrData
  items: TimelineItem[] | null
  error: string | null
}

const SNIPPET_LINES = 4

const REVIEW_COPY: Record<ReviewState, { text: string; tone: string; icon: ReactNode }> = {
  APPROVED: { text: 'approved these changes', tone: 'success', icon: <CheckIcon size={16} /> },
  CHANGES_REQUESTED: { text: 'requested changes', tone: 'danger', icon: <FileDiffIcon size={16} /> },
  COMMENTED: { text: 'reviewed', tone: 'neutral', icon: <EyeIcon size={16} /> },
  DISMISSED: { text: 'left a review that was dismissed', tone: 'neutral', icon: <EyeIcon size={16} /> },
}

const Avatar = ({ actor, size }: { actor: Actor; size: number }) =>
  actor.avatarUrl ? (
    <img className="avatar" src={actor.avatarUrl} width={size} height={size} alt={actor.login} loading="lazy" />
  ) : (
    <span className="avatar avatar-empty" style={{ width: size, height: size }} />
  )

const When = ({ iso, url }: { iso: string; url?: string }) => (
  <a className="when" href={url} target="_blank" rel="noreferrer" title={new Date(iso).toLocaleString()}>
    {timeAgo(iso)}
  </a>
)

const CommentBox = ({ author, createdAt, bodyHtml, url }: { author: Actor; createdAt: string; bodyHtml: string; url?: string }) => (
  <div className="tl-comment">
    <Avatar actor={author} size={32} />
    <div className="comment-box">
      <div className="comment-head">
        <strong>{author.login}</strong> commented <When iso={createdAt} url={url} />
      </div>
      <div className="comment-body">
        {bodyHtml ? <Markdown html={bodyHtml} /> : <em className="muted">No description provided.</em>}
      </div>
    </div>
  </div>
)

const ThreadBox = ({ thread }: { thread: Thread }) => {
  const lines = useMemo(() => parsePatch(thread.diffHunk).lines.slice(-SNIPPET_LINES), [thread.diffHunk])
  const html = useHighlighted(lines, thread.path, true)
  return (
    <div className="thread">
      <div className="thread-head">
        <span className="thread-path">{thread.path}</span>
        {thread.outdated && <span className="label-outline">Outdated</span>}
      </div>
      <div className="thread-snippet">
        {lines.map((line) => (
          <div className={`diff-row diff-${line.kind}`} key={line.idx}>
            <div className="gutter gutter-static">
              <span className="num">{line.oldNo ?? ''}</span>
              <span className="num">{line.newNo ?? ''}</span>
            </div>
            <CodeLine line={line} html={html?.get(line.idx)} />
          </div>
        ))}
      </div>
      {thread.comments.map((comment) => (
        <div className="thread-comment" key={comment.id}>
          <div className="thread-comment-head">
            <Avatar actor={comment.author} size={24} />
            <strong>{comment.author.login}</strong>
            <When iso={comment.createdAt} url={comment.url} />
          </div>
          <div className="thread-comment-body">
            <Markdown html={comment.bodyHtml} />
          </div>
        </div>
      ))}
    </div>
  )
}

const TimelineEntry = ({ item }: { item: TimelineItem }) => {
  if (item.kind === 'comment') return <CommentBox {...item} />
  if (item.kind === 'commits') {
    return (
      <div className="tl-commits">
        {item.commits.map((commit) => (
          <div className="tl-commit" key={commit.sha}>
            <span className="tl-commit-icon">
              <GitCommitIcon size={16} />
            </span>
            <Avatar actor={commit.author} size={20} />
            <a className="commit-title" href={commit.url} target="_blank" rel="noreferrer">
              {commit.title}
            </a>
            <a className="commit-sha" href={commit.url} target="_blank" rel="noreferrer">
              {commit.sha.slice(0, 7)}
            </a>
          </div>
        ))}
      </div>
    )
  }
  const copy = REVIEW_COPY[item.state]
  return (
    <div className="tl-review">
      <div className="tl-event">
        <span className={`tl-badge tone-${copy.tone}`}>{copy.icon}</span>
        <Avatar actor={item.author} size={20} />
        <span>
          <strong>{item.author.login}</strong> {copy.text} <When iso={item.createdAt} url={item.url} />
        </span>
      </div>
      {(item.bodyHtml || item.threads.length > 0) && (
        <div className="tl-review-content">
          {item.bodyHtml && (
            <div className="comment-box">
              <div className="comment-body">
                <Markdown html={item.bodyHtml} />
              </div>
            </div>
          )}
          {item.threads.map((thread) => (
            <ThreadBox key={thread.id} thread={thread} />
          ))}
        </div>
      )}
    </div>
  )
}

const reviewerStates = (data: PrData, items: TimelineItem[]) => {
  const states = new Map<string, { actor: Actor; state: ReviewState | 'PENDING' }>()
  for (const item of items) {
    if (item.kind !== 'review' || item.author.login === data.pr.author.login) continue
    const previous = states.get(item.author.login)
    if (item.state === 'COMMENTED' && previous && previous.state !== 'COMMENTED') continue
    states.set(item.author.login, { actor: item.author, state: item.state })
  }
  for (const actor of data.pr.requestedReviewers) states.set(actor.login, { actor, state: 'PENDING' })
  return [...states.values()]
}

const REVIEWER_ICON: Record<ReviewState | 'PENDING', ReactNode> = {
  APPROVED: <span className="add"><CheckIcon size={16} /></span>,
  CHANGES_REQUESTED: <span className="del"><FileDiffIcon size={16} /></span>,
  COMMENTED: <span className="muted"><CommentIcon size={16} /></span>,
  DISMISSED: <span className="muted"><CommentIcon size={16} /></span>,
  PENDING: <span className="pending"><DotFillIcon size={16} /></span>,
}

export const Conversation = memo(function Conversation({ data, items, error }: Props) {
  const reviewers = useMemo(() => reviewerStates(data, items ?? []), [data, items])
  return (
    <div className="conv">
      <div className="conv-main">
        <CommentBox
          author={data.pr.author}
          createdAt={data.pr.createdAt}
          bodyHtml={data.pr.bodyHtml}
          url={data.pr.url}
        />
        {error && <div className="banner banner-error">Could not load the conversation: {error}</div>}
        {!items && !error && <div className="tl-loading muted">Loading conversation…</div>}
        {items?.map((item) => (
          <TimelineEntry key={`${item.kind}-${item.kind === 'commits' ? item.commits[0].sha : item.id}`} item={item} />
        ))}
      </div>
      <aside className="conv-side">
        <section>
          <h3>Reviewers</h3>
          {reviewers.length === 0 && <span className="muted">No reviews</span>}
          {reviewers.map(({ actor, state }) => (
            <div className="reviewer" key={actor.login}>
              <Avatar actor={actor} size={20} />
              <span className="reviewer-name">{actor.login}</span>
              {REVIEWER_ICON[state]}
            </div>
          ))}
        </section>
        <section>
          <h3>Labels</h3>
          {data.pr.labels.length === 0 && <span className="muted">None yet</span>}
          <div className="labels">
            {data.pr.labels.map((label) => (
              <span
                className="label"
                key={label.name}
                style={{ ['--label' as string]: `#${label.color.replace(/[^0-9a-f]/gi, '')}` }}
              >
                {label.name}
              </span>
            ))}
          </div>
        </section>
      </aside>
    </div>
  )
})
