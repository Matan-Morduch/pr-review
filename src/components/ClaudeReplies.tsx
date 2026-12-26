import { useRef } from 'react'
import { draftId } from '../lib/drafts'
import { ChevronDownIcon, ChevronRightIcon } from '@primer/octicons-react'
import { previewOf, type ReplyRow, STATUS_LABEL, STATUS_TONE } from '../review/threads'
import { QueuedNote, useOnTheSide, useQueuePlace } from '../review/queue'
import { REPLY_KIND } from '../review/types'
import { useCollapsed } from './Collapse'
import { Answering, ChatLine, PendingMessage } from './Comments'
import { Mark } from '../factory/ui/kit'
import { Composer } from './Composer'
import { ANSWER_WORDS } from './composerVerbs'
import { ClaudeText } from './Markdown'
import { DiscussedAsk } from './DiscussedAsk'
import { askCounts, askOf, askTitle } from '../review/discussedAsk'

interface Props {
  cycle: number | null
  asks: ReplyRow[]
  leftAsIs: ReplyRow[]
  onJump: (row: ReplyRow) => void
  onAnswer: (threadId: number, text: string) => void
  onAskNow: (threadId: number, text: string) => unknown
  replyingId: number | null
  onEdit: (commentId: number, text: string) => void
  onDelete: (commentId: number) => void
}

interface RowProps extends Pick<Props, 'onJump' | 'onAnswer' | 'onAskNow' | 'replyingId' | 'onEdit' | 'onDelete'> {
  row: ReplyRow
  placeholder: string
}

const Row = ({ row, placeholder, onJump, onAnswer, onAskNow, replyingId, onEdit, onDelete }: RowProps) => {
  const { thread, reply } = row
  const place = useQueuePlace(`${REPLY_KIND}${thread.id}`)
  const side = useOnTheSide(`${REPLY_KIND}${thread.id}`)
  const busy = replyingId === thread.id
  const talk = thread.messages.slice(thread.messages.indexOf(reply) + 1).filter((message) => message.pendingCommentId === undefined)
  const where = thread.path ? `${thread.path.slice(thread.path.lastIndexOf('/') + 1)} ${thread.lineLabel}` : thread.lineLabel
  const view = askOf(row)
  const discussed = reply.status === 'question' && row.pending.length === 0 && view.discussed > 0
  const [folded, toggleFold] = useCollapsed(`reply-talk:${thread.id}`, true)
  const item = useRef<HTMLLIElement>(null)
  const writeAnswer = () => item.current?.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
  const hideTalk = discussed && folded
  return (
    <li className="reply-row" ref={item}>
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
      {discussed && <DiscussedAsk view={view} onAnswer={(text) => onAnswer(thread.id, text)} onWrite={writeAnswer} />}
      {!(hideTalk && view.latest) && (
        <div className="chat chat-claude">
          <div className="chat-who">{discussed ? 'Claude asked first' : 'Claude'}</div>
          <ClaudeText text={reply.text} />
        </div>
      )}
      {discussed && (
        <button className="link-button reply-row-fold" onClick={toggleFold} aria-expanded={!folded}>
          {folded ? <ChevronRightIcon size={12} /> : <ChevronDownIcon size={12} />}
          {folded ? 'Show' : 'Hide'} {view.latest ? 'the first question and ' : ''}the conversation ({view.discussed} message{view.discussed === 1 ? '' : 's'})
        </button>
      )}
      {!hideTalk &&
        talk.map((message, position) => <ChatLine key={position} entry={message} about={`${REPLY_KIND}${thread.id}`} />)}
      <Answering busy={busy} side={side} about={`${REPLY_KIND}${thread.id}`} />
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
      {row.pending.length === 0 && <Composer draft={draftId('thread', thread.id, 'panel')} placeholder={placeholder} words={reply.status === 'question' ? ANSWER_WORDS : undefined} onAsk={(text) => onAskNow(thread.id, text)} onAdd={(text) => onAnswer(thread.id, text)} />}
    </li>
  )
}

export const ClaudeReplies = ({ cycle, asks, leftAsIs, onJump, onAnswer, onAskNow, replyingId, onEdit, onDelete }: Props) => {
  const [collapsed, toggle] = useCollapsed(`claude-replies:${cycle ?? 0}`, false)
  const [leftCollapsed, toggleLeft] = useCollapsed(`claude-left:${cycle ?? 0}`, asks.length > 0)
  if (asks.length === 0 && leftAsIs.length === 0) return null
  const { open, discussed } = askCounts(asks)
  const title =
    asks.length === 0
      ? `Claude left ${leftAsIs.length} comment${leftAsIs.length === 1 ? '' : 's'} as is`
      : open > 0
        ? askTitle(open, discussed)
        : `All ${asks.length} answer${asks.length === 1 ? '' : 's'} written`
  const actions = { onJump, onAnswer, onAskNow, replyingId, onEdit, onDelete }
  return (
    <section className="review-status claude-replies" aria-label="Replies from Claude">
      <div className="claude-replies-head">
        <button className="icon-button" onClick={toggle} aria-label={collapsed ? 'Show the replies' : 'Hide the replies'} aria-expanded={!collapsed}>
          {collapsed ? <ChevronRightIcon size={16} /> : <ChevronDownIcon size={16} />}
        </button>
        <div>
          <strong className="review-status-title">
            <Mark tone={open > 0 ? 'you' : 'done'} />
            {title}
          </strong>
          {asks.length > 0 && <div className="muted">{open === 0 ? 'Send review delivers them.' : 'Claude changed nothing for these and waits. Answers are sent together with Send review.'}</div>}
        </div>
      </div>
      {!collapsed && (
        <>
          {asks.length > 0 && (
            <ul className="reply-rows">
              {asks.map((row) => (
                <Row key={row.thread.id} row={row} placeholder="Answer Claude, or ask something back first" {...actions} />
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
                      <Row key={row.thread.id} row={row} placeholder="Push back: reopens this comment in the next review" {...actions} />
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
