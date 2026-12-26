import { useState } from 'react'
import { timeAgo } from '../lib/time'
import type { Btw } from '../lib/useBtw'
import { ClaudeAnswer } from './ClaudeAnswer'
import { AnswerToOrchestrator } from './ToOrchestrator'

const SHOWN = 3

export const BtwPanel = ({ btw, title = '/btw', about = 'Another Claude answers here and changes nothing. It remembers the earlier questions here. The conversation above does not see them.' }: { btw: Btw; title?: string; about?: string }) => {
  const [all, setAll] = useState(false)
  if (btw.entries.length === 0 && !btw.error) return null
  const shown = all ? btw.entries : btw.entries.slice(-SHOWN)
  return (
    <section className="btw" aria-label="By the way">
      <div className="btw-head">
        <strong>{title}</strong>
        <span className="muted">{about}</span>
        <span className="file-spacer" />
        {btw.entries.length > SHOWN && (
          <button className="link-button" onClick={() => setAll(!all)}>
            {all ? 'Show the last few' : `Show all ${btw.entries.length}`}
          </button>
        )}
      </div>
      {shown.map((entry) => (
        <div key={entry.id} className={`btw-entry${entry.status === 'error' ? ' btw-failed' : ''}`}>
          <div className="btw-question">
            <span className="muted">You · {timeAgo(entry.at)}</span> {entry.question}
          </div>
          {entry.status === 'running' || entry.status === 'queued' ? (
            <div className="muted">
              <span className="spinner" /> {entry.status === 'queued' ? 'waits for the one before it…' : 'answering…'}
            </div>
          ) : (
            <AnswerToOrchestrator text={entry.answer} draft={`btw|${entry.id}`} render={(text) => <ClaudeAnswer text={text} />} />
          )}
        </div>
      ))}
      {btw.error && <div className="banner banner-error">{btw.error}</div>}
    </section>
  )
}
