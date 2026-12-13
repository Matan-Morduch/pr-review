import { ChevronDownIcon, ChevronRightIcon, CommentIcon } from '@primer/octicons-react'
import { keyLabel, keyPressed, keysOf } from '../lib/settings'
import { type ReactNode, useState } from 'react'
import { type CommentThread, previewOf, STATUS_LABEL, STATUS_TONE } from '../review/threads'
import { QueuedNote, useQueuePlace } from '../review/queue'
import { ASK_KIND, type QuestionThread, REPLY_KIND } from '../review/types'
import { closeDraft, draftId, draftText, openDraft, takeJustOpened, writeDraft } from '../lib/drafts'
import { requestFromThread } from '../review/requests'
import { carryTargets, useCarry } from '../review/carry'
import { useCollapsed } from './Collapse'
import { ClaudeText } from './Markdown'
import { ActionButton } from './ActionButton'

interface ComposerProps {
  initial?: string
  draft?: string
  placeholder?: string
  submitLabel?: string
  submitDisabled?: boolean
  disabledReason?: string
  note?: string
  problem?: string
  secondary?: { label: string; title?: string; onSave: (text: string) => unknown }
  onSave: (text: string) => unknown
  onCancel?: () => void
}

export const CommentComposer = ({
  initial = '',
  draft,
  placeholder,
  submitLabel,
  submitDisabled = false,
  disabledReason,
  note,
  problem,
  secondary,
  onSave,
  onCancel,
}: ComposerProps) => {
  const [text, setText] = useState(() => (draft ? draftText(draft) : null) || initial)
  const [focusOnOpen] = useState(() => (draft ? takeJustOpened(draft) : false))
  const submit = (action: (text: string) => unknown) => {
    const trimmed = text.trim()
    if (!trimmed) return
    const result = action(trimmed)
    setText('')
    if (draft) closeDraft(draft)
    return result
  }
  const cancel = () => {
    if (draft) closeDraft(draft)
    onCancel?.()
  }
  const save = () => {
    if (!submitDisabled) return submit(onSave)
  }
  return (
    <div className="composer">
      <textarea
        autoFocus={draft ? focusOnOpen : onCancel !== undefined}
        value={text}
        placeholder={placeholder ?? 'Leave a review comment for Claude'}
        onChange={(event) => {
          setText(event.target.value)
          if (draft) writeDraft(draft, event.target.value)
        }}
        onKeyDown={(event) => {
          if (keyPressed('send', event.nativeEvent, 'always')) save()
          if (event.key === 'Escape' && onCancel) cancel()
        }}
      />
      <div className="composer-actions">
        {problem ? <span className="composer-blocked">{problem}</span> : submitDisabled && disabledReason ? <span className="composer-blocked">{disabledReason}</span> : note ? <span className="composer-note">{note}</span> : <span className="muted">{keysOf('send') ? `${keyLabel('send')} to ${(submitLabel ?? 'save').toLowerCase()}` : ''}</span>}
        {onCancel && (
          <button className="btn" onClick={cancel}>
            Cancel
          </button>
        )}
        {secondary && (
          <ActionButton className="btn" title={secondary.title} onClick={() => submit(secondary.onSave)} disabled={!text.trim()}>
            {secondary.label}
          </ActionButton>
        )}
        <ActionButton className="btn btn-primary" onClick={save} disabled={submitDisabled || !text.trim()} title={submitDisabled ? disabledReason : undefined}>
          {submitLabel ?? 'Add comment'}
        </ActionButton>
      </div>
    </div>
  )
}

interface CollapsedProps {
  count: number
  preview: string
  pill: ReactNode
  onOpen: () => void
}

const CollapsedThread = ({ count, preview, pill, onOpen }: CollapsedProps) => (
  <button className="thread-collapsed" onClick={onOpen} title="Show this conversation">
    <ChevronRightIcon size={12} />
    <CommentIcon size={12} />
    <span className="thread-count">{count}</span>
    <span className="thread-preview">{preview}</span>
    {pill}
  </button>
)

const CollapseButton = ({ onClick }: { onClick: () => void }) => (
  <button
    className="icon-button thread-fold"
    onClick={(event) => {
      const card = event.currentTarget.closest('.comment-card')
      const parent = card?.parentElement ?? null
      const position = card && parent ? [...parent.children].indexOf(card) : -1
      const scrolledPastTop = (card?.getBoundingClientRect().top ?? 0) < (event.currentTarget.getBoundingClientRect().top - 40)
      onClick()
      if (scrolledPastTop && parent) requestAnimationFrame(() => parent.children[position]?.scrollIntoView({ block: 'center' }))
    }}
    title="Collapse this conversation"
    aria-label="Collapse conversation"
  >
    <ChevronDownIcon size={12} />
  </button>
)

interface PendingProps {
  text: string
  note: string
  onEdit: (text: string) => void
  onDelete: () => void
}

export const PendingMessage = ({ text, note, onEdit, onDelete }: PendingProps) => {
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <CommentComposer
        initial={text}
        submitLabel="Save"
        onCancel={() => setEditing(false)}
        onSave={(next) => {
          onEdit(next)
          setEditing(false)
        }}
      />
    )
  }
  return (
    <div className="chat chat-me">
      <div className="chat-who">
        You <span className="muted chat-note">{note}</span>
        <span className="file-spacer" />
        <button className="link-button" onClick={() => setEditing(true)}>
          Edit
        </button>
        <button className="link-button" onClick={onDelete}>
          Delete
        </button>
      </div>
      <div className="chat-text">{text}</div>
    </div>
  )
}

interface CommentThreadProps {
  thread: CommentThread
  collapsedByDefault: boolean
  busy: boolean
  disabled: boolean
  onAskNow: (id: number, text: string) => unknown
  onQueue: (id: number, text: string) => unknown
  onEdit: (id: number, text: string) => void
  onDelete: (id: number) => void
}

export const CommentThreadCard = ({
  thread,
  collapsedByDefault,
  busy,
  disabled,
  onAskNow,
  onQueue,
  onEdit,
  onDelete,
}: CommentThreadProps) => {
  const [collapsed, toggle] = useCollapsed(`comment:${thread.id}`, collapsedByDefault)
  const place = useQueuePlace(`${REPLY_KIND}${thread.id}`)
  const carry = useCarry()
  const carryTo = carry && thread.sent ? carryTargets(thread, carry.ownNumber) : []
  const pill = <span className={`pill pill-${STATUS_TONE[thread.status]}`}>{STATUS_LABEL[thread.status]}</span>
  if (collapsed) {
    return <CollapsedThread count={thread.messages.length} preview={previewOf(thread.messages[0]?.text ?? '')} pill={pill} onOpen={toggle} />
  }
  return (
    <div className="comment-card">
      <div className="comment-card-head">
        <CollapseButton onClick={toggle} />
        {pill}
        <span className="muted">
          #{thread.id} · {thread.lineLabel}
        </span>
      </div>
      <div className="question-messages">
        {thread.messages.map((entry, position) =>
          entry.pendingCommentId !== undefined ? (
            <PendingMessage
              key={position}
              text={entry.text}
              note={thread.sent ? '· goes with the next Send review' : '· not sent yet'}
              onEdit={(text) => onEdit(entry.pendingCommentId as number, text)}
              onDelete={() => onDelete(entry.pendingCommentId as number)}
            />
          ) : (
            <div className={`chat chat-${entry.role}`} key={position}>
              <div className="chat-who">
                {entry.role === 'me' ? 'You' : 'Claude'}
                {entry.status && <span className={`pill pill-${STATUS_TONE[entry.status]}`}>{STATUS_LABEL[entry.status]}</span>}
              </div>
              {entry.role === 'me' ? <div className="chat-text">{entry.text}</div> : <ClaudeText text={entry.text} />}
            </div>
          ),
        )}
        {busy && (
          <div className="muted">
            <span className="spinner" />
            Claude is answering…
          </div>
        )}
        {!busy && place !== null && <QueuedNote place={place} />}
        {carry && carryTo.length > 0 && (
          <div className="carry-row">
            {carryTo.map((number) => (
              <ActionButton
                key={number}
                className="btn"
                disabled={carry.busyFor !== null}
                title={`Adds this comment, with Claude's reply, to the open review of #${number}. It is sent there with that PR's next Send review.`}
                onClick={() => carry.carry(thread, number)}
              >
                {carry.busyFor === `${thread.id}:${number}` && <span className="spinner" />}
                Add to #{number}'s next review
              </ActionButton>
            ))}
          </div>
        )}
        {thread.sent && !busy && place === null && thread.status === 'question' && (
          <CommentComposer
            draft={draftId('thread', thread.id, 'answer')}
            placeholder="Your answer — sent with the next Send review"
            submitLabel="Final answer"
            secondary={{
              label: 'Ask',
              title: 'Ask Claude something back right away. It answers only and changes nothing.',
              onSave: (text) => onAskNow(thread.id, text),
            }}
            onSave={(text) => onQueue(thread.id, text)}
          />
        )}
        {thread.sent && !busy && place === null && thread.status !== 'question' && (
          <CommentComposer
            draft={draftId('thread', thread.id, 'reply')}
            placeholder="Reply — ask now for an answer only, or add a request to the next review"
            submitLabel="Ask now"
            submitDisabled={disabled}
            disabledReason="This PR has no Claude session yet, so there is nobody to ask. Pick one in Files changed → Review, on the left."
            secondary={{
              label: 'Add to next review',
              title: 'A new request: stays here and is sent with the next Send review',
              onSave: (text) => onQueue(thread.id, text),
            }}
            onSave={(text) => onAskNow(thread.id, text)}
          />
        )}
      </div>
    </div>
  )
}

interface ThreadProps {
  thread: QuestionThread
  busy: boolean
  starting?: boolean
  disabled: boolean
  onFollowUp: (id: number, text: string) => unknown
  onDelete: (id: number) => void
}

export const QuestionThreadCard = ({ thread, busy, starting = false, disabled, onFollowUp, onDelete }: ThreadProps) => {
  const place = useQueuePlace(`${ASK_KIND}${thread.id}`)
  const [collapsed, toggle] = useCollapsed(`question:${thread.id}`, false)
  const pill = <span className="pill pill-running">Question · {thread.lineLabel}</span>
  const lastAnswer = [...thread.messages].reverse().find((message) => message.role === 'claude')?.text ?? null
  if (collapsed) {
    return <CollapsedThread count={thread.messages.length} preview={previewOf(thread.messages[0]?.text ?? '')} pill={pill} onOpen={toggle} />
  }
  return (
    <div className="comment-card question-card">
      <div className="comment-card-head">
        <CollapseButton onClick={toggle} />
        {pill}
        <span className="file-spacer" />
        {lastAnswer && (
          <button
            className="link-button"
            title="Opens a review comment on this line, filled with Claude's last answer. Edit it, then add it: it is sent with the next Send review."
            onClick={() => {
              const comment = draftId('line', thread.path, thread.lineKey, 'comment')
              if (!draftText(comment)) writeDraft(comment, requestFromThread(lastAnswer))
              openDraft(comment)
            }}
          >
            Add to next review
          </button>
        )}
        <button className="link-button" onClick={() => onDelete(thread.id)} disabled={busy || place !== null}>
          Delete
        </button>
      </div>
      <div className="question-messages">
        {thread.messages.map((entry, position) => (
          <div className={`chat chat-${entry.role}`} key={position}>
            <div className="chat-who">{entry.role === 'me' ? 'You' : 'Claude'}</div>
            {entry.role === 'me' ? <div className="chat-text">{entry.text}</div> : <ClaudeText text={entry.text} />}
          </div>
        ))}
        {busy && (
          <div className="muted">
            <span className="spinner" />
            {starting ? 'Getting a Claude session ready for this PR. A first one can take a minute…' : 'Claude is answering…'}
          </div>
        )}
        {!busy && place !== null && <QueuedNote place={place} />}
        {!busy && place === null && (
          <CommentComposer
            draft={draftId('question', thread.id, 'follow-up')}
            placeholder={disabled ? 'Pick a Claude session first' : 'Ask a follow-up'}
            submitLabel="Ask"
            submitDisabled={disabled}
            disabledReason="This PR has no Claude session yet, so there is nobody to ask. Pick one in Files changed → Review, on the left."
            onSave={(text) => onFollowUp(thread.id, text)}
          />
        )}
      </div>
    </div>
  )
}

interface ExplainProps {
  id: string
  text: string
}

export const ExplainBox = ({ id, text }: ExplainProps) => {
  const [collapsed, toggle] = useCollapsed(`explain:${id}`, false)
  if (collapsed) {
    return (
      <div className="explain-collapsed">
        <CollapsedThread count={1} preview={previewOf(text, 140)} pill={<span className="pill">Explanation</span>} onOpen={toggle} />
      </div>
    )
  }
  return (
    <div className="explain-box">
      <div className="explain-label">
        <CollapseButton onClick={toggle} />
        Claude on what you see here
      </div>
      <ClaudeText text={text} />
    </div>
  )
}
