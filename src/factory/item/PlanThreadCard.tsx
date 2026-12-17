import { ChevronDownIcon, ChevronRightIcon, CommentIcon } from '@primer/octicons-react'
import { useState } from 'react'
import { ActionButton } from '../../components/ActionButton'
import { PendingMessage } from '../../components/Comments'
import { Composer } from '../../components/Composer'
import { ClaudeText } from '../../components/Markdown'
import type { BtwEntry } from '../../lib/btw'
import { draftId, openDraft, useOpenDrafts } from '../../lib/drafts'
import { timeAgo } from '../../lib/time'
import { leadReply, type PlanMessage, type PlanThread, STATE_LABEL, STATE_TONE, threadState, type WorkFacts } from '../../work/planThreads'

export type Act = (body: Record<string, unknown>) => Promise<boolean>

export interface ThreadCtx {
  workId: string
  facts: WorkFacts
  side: ReadonlyMap<string, BtwEntry>
  act: Act
}

export const COMPOSER_WORDS = {
  ask: 'Ask Claude',
  add: 'Add review comment',
  askTitle: 'A copy of the lead answers from the spec, the design, the ticket and the code. It changes nothing, and the lead does not see it.',
  addTitle: 'A change request for the lead. It waits with your other comments until you press Send review.',
}
export const COMPOSER_HINT = 'Ask Claude about this row, or write a review comment'

const ago = (at: string) => {
  const said = timeAgo(at)
  return said === 'now' ? 'just now' : `${said} ago`
}

const Answer = ({ message, thread, ctx, turned }: { message: PlanMessage; thread: PlanThread; ctx: ThreadCtx; turned: boolean }) => {
  const entry = message.side ? ctx.side.get(message.side) : undefined
  if (message.side && entry?.status !== 'error')
    return (
      <div className="muted plan-waiting" role="status">
        <span className="spinner" /> {entry?.status === 'queued' ? 'Waits for the question before it…' : 'A copy of the lead is answering; the lead works on.'}
      </div>
    )
  const failed = message.failed || entry?.status === 'error'
  return (
    <div className={failed ? 'chat chat-claude plan-failed' : 'chat chat-claude'}>
      <div className="chat-who">
        Claude <span className="side-note">{failed ? 'the answer failed' : 'a copy of the lead · changed nothing'}</span>
        <span className="file-spacer" />
        {!failed && !turned && !thread.resolvedAt && (
          <ActionButton className="link-button" title="Adds this answer as a review comment. Edit it before you send it." onClick={() => ctx.act({ do: 'to-comment', thread: thread.id, message: message.id })}>
            Make this a change request
          </ActionButton>
        )}
      </div>
      <ClaudeText text={(entry?.status === 'error' ? entry.answer : message.text) || 'No answer.'} />
    </div>
  )
}

const Line = ({ message, thread, ctx }: { message: PlanMessage; thread: PlanThread; ctx: ThreadCtx }) => {
  if (message.kind === 'answer') return <Answer message={message} thread={thread} ctx={ctx} turned={thread.messages.some((other) => other.from === message.id)} />
  if (message.kind === 'comment' && !message.sentAt)
    return (
      <PendingMessage
        text={message.text}
        note="· review comment, not sent yet"
        onEdit={(text) => void ctx.act({ do: 'edit', thread: thread.id, message: message.id, text })}
        onDelete={() => void ctx.act({ do: 'delete', thread: thread.id, message: message.id })}
      />
    )
  return (
    <div className="chat chat-me">
      <div className="chat-who">
        You <span className="muted chat-note">{message.kind === 'comment' ? `· review comment · sent ${ago(message.sentAt ?? message.at)}` : `· question · ${ago(message.at)}`}</span>
      </div>
      <div className="chat-text">{message.text}</div>
    </div>
  )
}

export const ThreadPill = ({ thread, facts }: { thread: PlanThread; facts: WorkFacts }) => {
  const state = threadState(thread, facts)
  return <span className={`pill pill-${STATE_TONE[state]}`}>{STATE_LABEL[state]}</span>
}

export const PlanThreadCard = ({ thread, ctx, outdated }: { thread: PlanThread; ctx: ThreadCtx; outdated: 'near' | 'gone' | null }) => {
  const state = threadState(thread, ctx.facts)
  const [open, setOpen] = useState(state !== 'resolved')
  const replyDraft = draftId('plan', ctx.workId, thread.id)
  const replying = useOpenDrafts().has(replyDraft)
  const reply = leadReply(thread, ctx.facts)
  const sent = thread.messages.some((message) => message.kind === 'comment' && message.sentAt)
  const comments = thread.messages.some((message) => message.kind === 'comment')
  const droppable = !sent && !thread.messages.some((message) => message.side)
  const pill = <ThreadPill thread={thread} facts={ctx.facts} />
  if (!open)
    return (
      <button className="thread-collapsed" id={`thread-${thread.id}`} onClick={() => setOpen(true)} title="Show this thread">
        <ChevronRightIcon size={12} />
        <CommentIcon size={12} />
        <span className="thread-count">{thread.messages.length}</span>
        <span className="thread-preview">{thread.messages[0]?.text ?? thread.anchor.quote}</span>
        {pill}
      </button>
    )
  return (
    <div className="comment-card plan-thread" id={`thread-${thread.id}`} data-thread={thread.id}>
      <div className="comment-card-head">
        <button className="icon-button thread-fold" onClick={() => setOpen(false)} title="Fold this thread" aria-label="Fold thread">
          <ChevronDownIcon size={12} />
        </button>
        {pill}
        {outdated && <span className="pill pill-quiet">Outdated</span>}
        <span className="file-spacer" />
        {comments && sent && (thread.resolvedAt ? <ActionButton className="link-button" onClick={() => ctx.act({ do: 'reopen', thread: thread.id })}>Reopen</ActionButton> : <ActionButton className="link-button" onClick={() => ctx.act({ do: 'resolve', thread: thread.id })}>Resolve</ActionButton>)}
        {droppable && (
          <ActionButton className="link-button" title="Deletes this thread. Nothing of it went to the lead." onClick={() => ctx.act({ do: 'drop', thread: thread.id })}>
            Delete
          </ActionButton>
        )}
      </div>
      <div className="question-messages">
        {outdated && (
          <div className="plan-was">
            <span className="muted">{outdated === 'near' ? 'The row changed. It said:' : 'The row is gone. It said:'}</span>
            <blockquote>{thread.anchor.quote}</blockquote>
          </div>
        )}
        {thread.messages.map((message) => (
          <Line key={message.id} message={message} thread={thread} ctx={ctx} />
        ))}
        {reply && (
          <details className="plan-reply">
            <summary>The lead answered {ago(reply.at)}</summary>
            <ClaudeText text={reply.text} />
          </details>
        )}
        {replying ? (
          <Composer draft={replyDraft} placeholder="Ask a follow-up, or add a review comment" words={COMPOSER_WORDS} onAsk={(text) => ctx.act({ do: 'ask', thread: thread.id, text })} onAdd={(text) => ctx.act({ do: 'comment', thread: thread.id, text })} onCancel={() => undefined} />
        ) : (
          <div className="plan-thread-actions">
            <button className="link-button" onClick={() => openDraft(replyDraft)}>
              Reply
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
