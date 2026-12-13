import { useEffect, useState } from 'react'
import { changeFutureIdea, fetchFutureIdeas } from '../api'
import { ActionButton } from '../components/ActionButton'
import type { FutureIdea } from './futureIdeas'
import './work.css'

const STATUS_LABEL: Record<FutureIdea['status'], string> = { next: 'Next', later: 'Later', done: 'Done' }

export const FutureIdeasPanel = () => {
  const [ideas, setIdeas] = useState<FutureIdea[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const act = (work: Promise<{ ideas: FutureIdea[] }>) =>
    work.then(
      (view) => {
        setIdeas(view.ideas)
        setError(null)
      },
      (failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)),
    )
  useEffect(() => void act(fetchFutureIdeas()), [])
  const add = () => {
    if (!title.trim()) return
    return act(changeFutureIdea({ add: title, text })).then(() => {
      setTitle('')
      setText('')
    })
  }
  return (
    <section className="wk-panel future-panel" aria-label="Future ideas">
      <h2>Future ideas</h2>
      <p className="muted">Things to build into this tool later. Nothing here runs; it is a list to come back to.</p>
      {error && <div className="banner banner-error">{error}</div>}
      {!ideas && !error && <div className="muted">Loading…</div>}
      <ol className="wk-future">
        {ideas?.map((idea, index) => (
          <li key={idea.id}>
            <b>{idea.title}</b> <span className={idea.status === 'next' ? 'hub-text-approved' : 'muted'}>{STATUS_LABEL[idea.status]}</span>
            {idea.text && <div className="muted">{idea.text}</div>}
            <div className="wk-actions">
              {(['next', 'later', 'done'] as const)
                .filter((status) => status !== idea.status)
                .map((status) => (
                  <ActionButton key={status} className="link-button" onClick={() => act(changeFutureIdea({ id: idea.id, status }))}>
                    Mark {STATUS_LABEL[status].toLowerCase()}
                  </ActionButton>
                ))}
              <ActionButton className="link-button" disabled={index === 0} onClick={() => act(changeFutureIdea({ id: idea.id, move: 'up' }))}>
                Up
              </ActionButton>
              <ActionButton className="link-button" disabled={index === (ideas?.length ?? 0) - 1} onClick={() => act(changeFutureIdea({ id: idea.id, move: 'down' }))}>
                Down
              </ActionButton>
              <ActionButton className="link-button" onClick={() => act(changeFutureIdea({ id: idea.id, remove: true }))}>
                Remove
              </ActionButton>
            </div>
          </li>
        ))}
      </ol>
      <form
        className="future-add"
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
      >
        <input className="wk-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="A new idea" aria-label="New idea" />
        <textarea className="wk-editor future-add-text" value={text} onChange={(event) => setText(event.target.value)} placeholder="Why, and what it would do (optional)" aria-label="New idea details" />
        <ActionButton className="btn btn-primary" disabled={!title.trim()} onClick={add}>
          Add
        </ActionButton>
      </form>
    </section>
  )
}
