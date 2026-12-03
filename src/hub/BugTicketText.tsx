import { useEffect, useState } from 'react'
import { fetchBugDetail } from '../api'
import { ClaudeText } from '../components/Markdown'
import { timeAgo } from '../lib/time'
import type { BugDetail } from './hub'

type Loaded = { state: 'loading' } | { state: 'failed'; reason: string } | { state: 'ready'; bug: BugDetail | null }

export const BugTicketText = ({ id, withTitle = false }: { id: string; withTitle?: boolean }) => {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  useEffect(() => {
    let current = true
    setLoaded({ state: 'loading' })
    fetchBugDetail(id)
      .then((answer) => current && setLoaded({ state: 'ready', bug: answer.bug }))
      .catch((failure: unknown) => current && setLoaded({ state: 'failed', reason: failure instanceof Error ? failure.message : String(failure) }))
    return () => {
      current = false
    }
  }, [id])
  if (loaded.state === 'loading')
    return (
      <p className="muted">
        <span className="spinner" />
        Loading the ticket from Linear…
      </p>
    )
  if (loaded.state === 'failed') return <div className="banner banner-error">Could not load the ticket from Linear: {loaded.reason}</div>
  if (loaded.bug === null) return <p className="muted">Linear is not connected, or the ticket is gone.</p>
  const { bug } = loaded
  return (
    <>
      {withTitle && (
        <div>
          <h2 className="bug-dialog-title">{bug.title}</h2>
          <span className="muted">
            {bug.state} · {bug.assignee ?? 'nobody assigned'}
            {bug.creator ? ` · from ${bug.creator}` : ''}
          </span>
        </div>
      )}
      <section className="bug-dialog-part">
        <h3>Description</h3>
        {bug.description.trim() ? <ClaudeText text={bug.description} /> : <p className="muted">The ticket has no description.</p>}
      </section>
      <section className="bug-dialog-part">
        <h3>
          Comments <span className="muted">{bug.comments.length}</span>
        </h3>
        {bug.comments.length === 0 && <p className="muted">No comments.</p>}
        {bug.comments.map((comment) => (
          <div className={comment.replyTo ? 'bug-comment bug-comment-reply' : 'bug-comment'} key={comment.id}>
            <div className="bug-comment-head">
              <strong>{comment.author}</strong> <span className="muted">{timeAgo(comment.at)}</span>
            </div>
            <ClaudeText text={comment.body} />
          </div>
        ))}
      </section>
    </>
  )
}
