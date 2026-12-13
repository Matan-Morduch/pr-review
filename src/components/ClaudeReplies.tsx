import { draftId } from '../lib/drafts'
import { ChevronDownIcon, ChevronRightIcon } from '@primer/octicons-react'
import { previewOf, type ReplyRow, STATUS_LABEL, STATUS_TONE } from '../review/threads'
import { QueuedNote, useQueuePlace } from '../review/queue'
import { REPLY_KIND } from '../review/types'
import { useCollapsed } from './Collapse'
import { CommentComposer, PendingMessage } from './Comments'
import { ClaudeText } from './Markdown'
import { ActionButton } from './ActionButton'

interface Props {
  cycle: number | null
  asks: ReplyRow[]
  leftAsIs: ReplyRow[]
  pendingCount: number
  canSend: boolean
  onJump: (row: ReplyRow) => void
  onAnswer: (threadId: number, text: string) => void
  onAskNow: (threadId: number, text: string) => unknown
  replyingId: number | null
  onEdit: (commentId: number, text: string) => void
  onDelete: (commentId: number) => void
  onSend: () => unknown
}

interface RowProps extends Pick<Props, 'onJump' | 'onAnswer' | 'onAskNow' | 'replyingId' | 'onEdit' | 'onDelete'> {
  row: ReplyRow
  placeholder: string
  submitLabel: string
}

const Row = ({ row, placeholder, submitLabel, onJump, onAnswer, onAskNow, replyingId, onEdit, onDelete }: RowProps) => {
  const { thread, reply } = row
  const place = useQueuePlace(`${REPLY_KIND}${thread.id}`)
  const busy = replyingId === thread.id
  const talk = thread.messages.slice(thread.messages.indexOf(reply) + 1).filter((message) => message.pendingCommentId === undefined)
  const where = thread.path ? `${thread.path.slice(thread.path.lastIndexOf('/') + 1)} ${thread.lineLabel}` : thread.lineLabel
  return (
    <li className="reply-row">
      <div className="reply-row-head">
        <span className={`pill pill-${STATUS_TONE[reply.status ?? 'answered']}`}>{STATUS_LABEL[reply.status ?? 'answered']}</span>
        <button className="link-button reply-row-where" onClick={() => onJump(row)} title="Open this place in the code">
          #{thread.id} · {where}
        </button>
      </div>
      {row.asked && (
        <div className="muted reply-row-asked" title={row.asked}>
          You: {previewOf(row.asked, 220)}
        </div>
      )}
      <div className="chat chat-claude">
        <div className="chat-who">Claude</div>
        <ClaudeText text={reply.text} />
      </div>
      {talk.map((message, position) => (
        <div className={`chat chat-${message.role}`} key={position}>
          <div className="chat-who">{message.role === 'me' ? 'You' : 'Claude'}</div>
          {message.role === 'me' ? <div className="chat-text">{message.text}</div> : <ClaudeText text={message.text} />}
        </div>
      ))}
      {busy && (
        <div className="muted">
          <span className="spinner" />
          Claude is answering…
        </div>
      )}
      {!busy && place !== null && <QueuedNote place={place} />}
      {row.pending.map((message) => (
        <PendingMessage
          key={message.pendingCommentId}
          text={message.text}
          note="· goes with the next Send review"
          onEdit={(text) => onEdit(message.pendingCommentId as number, text)}
          onDelete={() => onDelete(message.pendingCommentId as number)}
        />
      ))}
      {row.pending.length === 0 && !busy && place === null && (
        <CommentComposer
          draft={draftId('thread', thread.id, 'panel')}
          placeholder={placeholder}
          submitLabel={submitLabel}
          secondary={{
            label: 'Ask',
            title: 'Talk it over with Claude right away. It answers only and changes nothing. Nothing is sent with the review.',
            onSave: (text) => onAskNow(thread.id, text),
          }}
          onSave={(text) => onAnswer(thread.id, text)}
        />
      )}
    </li>
  )
}

export const ClaudeReplies = ({ cycle, asks, leftAsIs, pendingCount, canSend, onJump, onAnswer, onAskNow, replyingId, onEdit, onDelete, onSend }: Props) => {
  const [collapsed, toggle] = useCollapsed(`claude-replies:${cycle ?? 0}`, false)
  const [leftCollapsed, toggleLeft] = useCollapsed(`claude-left:${cycle ?? 0}`, asks.length > 0)
  if (asks.length === 0 && leftAsIs.length === 0) return null
  const open = asks.filter((row) => row.pending.length === 0).length
  const title =
    asks.length === 0
      ? `Claude left ${leftAsIs.length} comment${leftAsIs.length === 1 ? '' : 's'} as is`
      : open > 0
        ? `Claude needs ${open} answer${open === 1 ? '' : 's'} from you`
        : `All ${asks.length} answer${asks.length === 1 ? '' : 's'} written`
  const actions = { onJump, onAnswer, onAskNow, replyingId, onEdit, onDelete }
  return (
    <section className={`review-status claude-replies${open > 0 ? ' claude-replies-open' : ''}`} aria-label="Replies from Claude">
      <div className="claude-replies-head">
        <button className="icon-button" onClick={toggle} aria-label={collapsed ? 'Show the replies' : 'Hide the replies'} aria-expanded={!collapsed}>
          {collapsed ? <ChevronRightIcon size={16} /> : <ChevronDownIcon size={16} />}
        </button>
        <strong className="review-status-title">{title}</strong>
        <span className="muted">
          {asks.length > 0 && open === 0 && 'Send review delivers them.'}
          {open > 0 && 'Claude changed nothing for these and waits. Answers are sent together with Send review.'}
        </span>
        <span className="file-spacer" />
        {pendingCount > 0 && (
          <ActionButton className="btn btn-primary" onClick={() => onSend()} disabled={!canSend}>
            Send review ({pendingCount})
          </ActionButton>
        )}
      </div>
      {!collapsed && (
        <>
          {asks.length > 0 && (
            <ul className="reply-rows">
              {asks.map((row) => (
                <Row key={row.thread.id} row={row} placeholder="Final answer goes with the next Send review — or Ask to talk it over first" submitLabel="Final answer" {...actions} />
              ))}
            </ul>
          )}
          {leftAsIs.length > 0 && (
            <>
              {asks.length > 0 && (
                <button className="link-button claude-left-toggle" onClick={toggleLeft} aria-expanded={!leftCollapsed}>
                  {leftCollapsed ? <ChevronRightIcon size={12} /> : <ChevronDownIcon size={12} />}
                  Claude left {leftAsIs.length} comment{leftAsIs.length === 1 ? '' : 's'} as is
                </button>
              )}
              {(asks.length === 0 || !leftCollapsed) && (
                <>
                  <div className="muted">No answer needed. Writing nothing means you agree; a reply reopens the comment in the next review.</div>
                  <ul className="reply-rows">
                    {leftAsIs.map((row) => (
                      <Row key={row.thread.id} row={row} placeholder="Push back — reopens this comment in the next review" submitLabel="Add to next review" {...actions} />
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}
