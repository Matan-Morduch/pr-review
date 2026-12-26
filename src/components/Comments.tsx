import { ChevronDownIcon, ChevronRightIcon, CommentIcon } from '@primer/octicons-react'
import { keyPressed } from '../lib/settings'
import { type ReactNode, useEffect, useState } from 'react'
import { type CommentThread, pillOf, previewOf, STATUS_LABEL, STATUS_TONE, type ThreadMessage } from '../review/threads'
import { QueuedNote, useOnTheSide, useQueuePlace } from '../review/queue'
import { ASK_KIND, type ChatMessage, type QuestionThread, REPLY_KIND } from '../review/types'
import { draftId } from '../lib/drafts'
import { Menu } from '../factory/ui/kit'
import { useVerbs } from '../review/verbs'
import { Composer, Suggestions } from './Composer'
import { ANSWER_WORDS } from './composerVerbs'
import { carryTargets, useCarry } from '../review/carry'
import { useCollapsed } from './Collapse'
import { ClaudeText } from './Markdown'
import { ActionButton } from './ActionButton'
import { useOffer } from './pr/useOffer'
import { threadKey } from '../review/answerMarks'
import { markAnswerSeen } from '../review/seenAnswers'
import { AnswerToOrchestrator } from './ToOrchestrator'
import { unanswered } from '../review/answers'
import { useThreadActions } from '../review/threadActions'

interface EditProps {
  initial: string
  onSave: (text: string) => unknown
  onCancel: () => void
}

export const EditBox = ({ initial, onSave, onCancel }: EditProps) => {
  const [text, setText] = useState(initial)
  const save = () => {
    if (text.trim()) return onSave(text.trim())
  }
  return (
    <div className="composer">
      <textarea
        autoFocus
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (keyPressed('send', event.nativeEvent, 'always')) void save()
          if (event.key === 'Escape') onCancel()
        }}
      />
      <div className="composer-actions">
        <button className="btn" onClick={onCancel}>
          Cancel
        </button>
        <ActionButton className="btn" onClick={save} disabled={!text.trim()}>
          Save
        </ActionButton>
      </div>
    </div>
  )
}

export const ChatLine = ({ entry, about, removable = false }: { entry: ThreadMessage | ChatMessage; about: string; removable?: boolean }) => {
  const { addSuggestion } = useVerbs()
  const actions = useThreadActions()
  const status = 'status' in entry ? entry.status : undefined
  return (
    <div className={`chat chat-${entry.role}`}>
      <div className="chat-who">
        {entry.role === 'me' ? 'You' : 'Claude'}
        {status && <span className={`pill pill-${STATUS_TONE[status]}`}>{STATUS_LABEL[status]}</span>}
        {entry.side && <span className="side-note">answered on the side</span>}
        {entry.stopped && <span className="chat-note">· Stopped</span>}
        {removable && actions && (
          <>
            <span className="file-spacer" />
            <button className="link-button" title="Takes this message out of the conversation. Claude never answered it." onClick={() => actions.remove(about, entry.at)}>
              Remove
            </button>
          </>
        )}
      </div>
      {entry.role === 'me' ? <div className="chat-text">{entry.text}</div> : entry.text && <AnswerToOrchestrator text={entry.text} draft={`${about}|${entry.at}`} render={(text) => <ClaudeText text={text} />} />}
      {entry.suggests && <Suggestions suggests={entry.suggests} onAdd={(text) => addSuggestion(about, entry.at, text)} />}
    </div>
  )
}

export const StopAnswer = ({ about }: { about: string }) => {
  const actions = useThreadActions()
  const [stopping, setStopping] = useState(false)
  if (!actions) return null
  return (
    <button
      className="link-button"
      disabled={stopping}
      title="Stops Claude's answer here. Your message stays; you can remove it."
      onClick={() => {
        setStopping(true)
        actions.stop(about)
      }}
    >
      {stopping ? 'Stopping…' : 'Stop'}
    </button>
  )
}

export const Answering = ({ busy, side, starting = false, about }: { busy: boolean; side: boolean; starting?: boolean | string; about?: string }) =>
  busy || side ? (
    <div className="muted answering">
      <span className="spinner" />
      {typeof starting === 'string' ? starting : starting ? 'Starting Claude for this PR…' : side && !busy ? 'Another Claude is answering, so the work goes on.' : 'Claude is answering…'}
      {about && !starting && <StopAnswer about={about} />}
    </div>
  ) : null

const Queued = ({ place, about }: { place: number; about: string }) => (
  <div className="answering">
    <QueuedNote place={place} />
    <StopAnswer about={about} />
  </div>
)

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
  const offer = useOffer()
  if (editing) {
    return (
      <EditBox
        initial={text}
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
        You <span className="muted chat-note">{offer.review ? note : `· ${offer.unsent}`}</span>
        <span className="file-spacer" />
        {offer.review && (
          <button className="link-button" onClick={() => setEditing(true)}>
            Edit
          </button>
        )}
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
  onAskNow: (id: number, text: string) => unknown
  onQueue: (id: number, text: string) => unknown
  onEdit: (id: number, text: string) => void
  onDelete: (id: number) => void
}

export const CommentThreadCard = ({
  thread,
  collapsedByDefault,
  busy,
  onAskNow,
  onQueue,
  onEdit,
  onDelete,
}: CommentThreadProps) => {
  const [collapsed, toggle] = useCollapsed(`comment:${thread.id}`, collapsedByDefault)
  const place = useQueuePlace(`${REPLY_KIND}${thread.id}`)
  const side = useOnTheSide(`${REPLY_KIND}${thread.id}`)
  const carry = useCarry()
  const carryTo = carry && thread.sent ? carryTargets(thread, carry.ownNumber) : []
  const { label, tone } = pillOf(thread.status, !useOffer().review)
  const pill = <span className={`pill pill-${tone}`}>{label}</span>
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
        {carry && carryTo.length > 0 && (
          <span className="sf thread-more">
            <Menu label="More about this comment">
              {carryTo.map((number) => (
                <ActionButton key={number} disabled={carry.busyFor !== null} title={`Adds this comment, with Claude's reply, to the open review of #${number}. It is sent there with that PR's next Send review.`} onClick={() => carry.carry(thread, number)}>
                  Move to #{number}
                </ActionButton>
              ))}
            </Menu>
          </span>
        )}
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
            <ChatLine key={position} entry={entry} about={`${REPLY_KIND}${thread.id}`} />
          ),
        )}
        <Answering busy={busy} side={side} about={`${REPLY_KIND}${thread.id}`} />
        {!busy && place !== null && <Queued place={place} about={`${REPLY_KIND}${thread.id}`} />}
        {thread.sent && (
          <Composer
            draft={draftId('thread', thread.id, thread.status === 'question' ? 'answer' : 'reply')}
            placeholder={thread.status === 'question' ? 'Answer Claude, or ask something back first' : 'Reply…'}
            words={thread.status === 'question' ? ANSWER_WORDS : undefined}
            onAsk={(text) => onAskNow(thread.id, text)}
            onAdd={(text) => onQueue(thread.id, text)}
          />
        )}
      </div>
    </div>
  )
}

interface ThreadProps {
  thread: QuestionThread
  busy: boolean
  starting?: boolean | string
  onFollowUp: (id: number, text: string) => unknown
  onDelete: (id: number) => void
}

const SEEN_AFTER_MS = 1000

// An answer counts as seen once its card has been on the screen for a moment, not when you only scroll past it.
const useSeenWhenShown = (thread: QuestionThread) => {
  const last = thread.messages.at(-1)
  const answeredAt = last?.role === 'claude' ? last.at : null
  const key = threadKey(thread)
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!box || !answeredAt || typeof IntersectionObserver === 'undefined') return
    let timer = 0
    const watcher = new IntersectionObserver(([entry]) => {
      window.clearTimeout(timer)
      if (entry?.isIntersecting) timer = window.setTimeout(() => markAnswerSeen(key, answeredAt), SEEN_AFTER_MS)
    }, { threshold: 0.5 })
    watcher.observe(box)
    return () => {
      window.clearTimeout(timer)
      watcher.disconnect()
    }
  }, [box, answeredAt, key])
  return setBox
}

export const QuestionThreadCard = ({ thread, busy, starting = false, onFollowUp, onDelete }: ThreadProps) => {
  const place = useQueuePlace(`${ASK_KIND}${thread.id}`)
  const { addFromQuestion } = useVerbs()
  const side = useOnTheSide(`${ASK_KIND}${thread.id}`)
  const [collapsed, toggle] = useCollapsed(`question:${thread.id}`, false)
  const pill = <span className="pill pill-running">Question · {thread.lineLabel}</span>
  const seenRef = useSeenWhenShown(thread)
  const about = `${ASK_KIND}${thread.id}`
  const removable = busy || side || place !== null ? new Set<number>() : unanswered(thread.messages)
  if (collapsed) {
    return <CollapsedThread count={thread.messages.length} preview={previewOf(thread.messages[0]?.text ?? '')} pill={pill} onOpen={toggle} />
  }
  return (
    <div className="comment-card question-card" id={`question-${thread.id}`} ref={seenRef}>
      <div className="comment-card-head">
        <CollapseButton onClick={toggle} />
        {pill}
        <span className="file-spacer" />
        <button className="link-button" onClick={() => onDelete(thread.id)} disabled={busy || side || place !== null}>
          Delete
        </button>
      </div>
      <div className="question-messages">
        {thread.messages.map((entry, position) => (
          <ChatLine key={position} entry={entry} about={about} removable={removable.has(position)} />
        ))}
        <Answering busy={busy} side={side} starting={starting} about={about} />
        {!busy && place !== null && <Queued place={place} about={about} />}
        {!starting && <Composer draft={draftId('question', thread.id, 'follow-up')} placeholder="Ask a follow-up, or say what should change" onAsk={(text) => onFollowUp(thread.id, text)} onAdd={(text) => addFromQuestion(thread, text)} />}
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
