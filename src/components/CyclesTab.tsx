import { useState } from 'react'
import { writeFeedbackReport } from '../api'
import { timeAgo } from '../lib/time'
import type { ReviewCycle } from '../review/types'
import type { Review } from '../review/useReview'
import { toStatus } from '../review/prompts'
import { STATUS_LABEL, STATUS_TONE } from '../review/threads'
import { ActionButton } from './ActionButton'
import { ClaudeText } from './Markdown'
import { OrderHistory } from './OrderHistory'

interface Props {
  review: Review
  onReply: (text: string) => void
  pr: string
}

const statusOf = (cycle: ReviewCycle) =>
  cycle.finishedAt ? 'answered' : cycle.sentAt ? 'sent — Claude is working' : 'open'

const FeedbackCard = ({ review, pr }: { review: Review; pr: string }) => {
  const notes = review.state.toolNotes ?? []
  const [report, setReport] = useState<{ path: string; notes: number } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const prompt = report
    ? `Read ${report.path}. It holds my notes about the PR review tool from one review, with the order Claude produced and how the review went. Propose concrete changes to the skill files it names (and to the app where a note is about the app), show them to me, and apply them after I agree.`
    : ''
  const write = () =>
    writeFeedbackReport(pr)
      .then((written) => {
        setReport(written)
        setFailure(null)
        setCopied(false)
      })
      .catch((error: unknown) => setFailure(error instanceof Error ? error.message : String(error)))
  return (
    <section className="cycle feedback-card">
      <header className="cycle-head">
        <h2>Tool feedback</h2>
        <span className="pill">{notes.length} note{notes.length === 1 ? '' : 's'}</span>
        <span className="muted">Notes you left under steps about the review tool itself</span>
      </header>
      {notes.map((note) => (
        <div className="cycle-comment" key={note.id}>
          <div className="cycle-where">
            <span className="muted">
              cycle {note.cycle} · step {note.step} of {note.of}
            </span>{' '}
            <code>{note.sectionTitle}</code>
          </div>
          <div className="chat chat-me">
            <div className="chat-text">{note.text}</div>
          </div>
        </div>
      ))}
      <div className="feedback-actions">
        <ActionButton className="btn" onClick={write}>
          Write feedback report
        </ActionButton>
        <span className="muted">One file with your notes, every order and its steps, comments, replies and questions — for an agent to improve the skills from.</span>
      </div>
      {failure && <div className="banner banner-error">{failure}</div>}
      {report && (
        <div className="feedback-result">
          <div>
            Written: <code>{report.path}</code>
          </div>
          <div className="muted">Open a Claude Code session in the pr-review folder and paste this:</div>
          <pre className="cycle-excerpt">{prompt}</pre>
          <button
            className="btn"
            onClick={() =>
              void navigator.clipboard.writeText(prompt).then(() => {
                setCopied(true)
              })
            }
          >
            {copied ? 'Copied' : 'Copy prompt'}
          </button>
        </div>
      )}
    </section>
  )
}

export const CyclesTab = ({ review, onReply, pr }: Props) => {
  const cycles = [...review.state.cycles].reverse()
  return (
    <div className="cycles">
      <FeedbackCard review={review} pr={pr} />
      {cycles.length === 0 && (
        <div className="empty">No review cycles yet. Open Files changed → Review, pick a session and generate an order.</div>
      )}
      {cycles.map((cycle) => (
        <section className="cycle" key={cycle.number}>
          <header className="cycle-head">
            <h2>Cycle {cycle.number}</h2>
            <span className={`pill pill-${cycle.finishedAt ? 'done' : cycle.sentAt ? 'running' : 'pending'}`}>
              {statusOf(cycle)}
            </span>
            <span className="muted">
              at {cycle.headSha.slice(0, 7)} · started {timeAgo(cycle.startedAt)}
              {cycle.sentAt && ` · sent ${timeAgo(cycle.sentAt)}`}
            </span>
          </header>

          {cycle.summary && (
            <div className="cycle-block">
              <h3>Claude's summary</h3>
              <ClaudeText text={cycle.summary} />
            </div>
          )}

          <div className="cycle-block">
            <h3>Comments ({cycle.comments.length})</h3>
            {cycle.comments.length === 0 && <span className="muted">None.</span>}
            {cycle.comments.map((comment) => {
              const reply = cycle.replies.find((candidate) => candidate.id === comment.id)
              const chat = review.state.commentChats?.[String(comment.id)] ?? []
              return (
                <div className="cycle-comment" key={comment.id}>
                  <div className="cycle-where">
                    <span className="muted">#{comment.id}{comment.replyTo !== undefined && ` · follow-up to #${comment.replyTo}`}</span> {comment.path && <code>{comment.path}</code>}{' '}
                    <span className="muted">{comment.lineLabel}</span>
                  </div>
                  {comment.excerpt && <pre className="cycle-excerpt">{comment.excerpt}</pre>}
                  <div className="chat chat-me">
                    <div className="chat-who">You</div>
                    <div className="chat-text">{comment.text}</div>
                  </div>
                  {reply && (
                    <div className="chat chat-claude">
                      <div className="chat-who">
                        Claude <span className={`pill pill-${STATUS_TONE[toStatus(reply.status)]}`}>{STATUS_LABEL[toStatus(reply.status)]}</span>
                        <button className="link-button" onClick={() => onReply(`About comment #${comment.id}: `)}>
                          Reply
                        </button>
                      </div>
                      <ClaudeText text={reply.text} />
                    </div>
                  )}
                  {!reply && cycle.finishedAt && <div className="muted">No reply for this comment.</div>}
                  {chat.map((entry, position) => (
                    <div className={`chat chat-${entry.role}`} key={position}>
                      <div className="chat-who">{entry.role === 'me' ? 'You' : 'Claude'}</div>
                      {entry.role === 'me' ? <div className="chat-text">{entry.text}</div> : <ClaudeText text={entry.text} />}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>

          {cycle.sections && (
            <details className="cycle-block">
              <summary>Review order ({cycle.sections.length} sections)</summary>
              <ol className="cycle-order">
                {cycle.sections.map((section) => (
                  <li key={section.id}>
                    <strong>{section.title}</strong>
                    {section.why && <div className="muted">{section.why}</div>}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </section>
      ))}
      <OrderHistory
        entries={review.orderLog}
        pr={pr}
        activeRunId={review.busy && review.run?.kind === 'order' ? review.run.id : null}
        onStop={review.stop}
        onClose={review.closeOrder}
      />
    </div>
  )
}
