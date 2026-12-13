import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { updateWork, type WorkView } from '../api'
import { ActionButton } from '../components/ActionButton'
import { ClaudeText } from '../components/Markdown'
import { useLockScroll } from '../lib/useLockScroll'
import { readTicketEdit, saveTicketEdit } from './ticketDraftEdit'
import type { StepName, TicketDraft } from './work'
import './work.css'
import './ticketDraft.css'

type Act = (work: () => Promise<WorkView>) => Promise<boolean>
type Step = (body: { step: StepName } & Record<string, unknown>) => unknown

const OPEN_KEY = 'pr-review.ticket-draft-open'

const readOpen = (id: string): boolean => {
  try {
    return window.sessionStorage.getItem(OPEN_KEY) === id
  } catch {
    return false
  }
}

const saveOpen = (id: string, open: boolean) => {
  try {
    if (open) window.sessionStorage.setItem(OPEN_KEY, id)
    else window.sessionStorage.removeItem(OPEN_KEY)
  } catch {
    return
  }
}

const CreateButton = ({ title, disabled, onCreate }: { title: string; disabled: boolean; onCreate: () => unknown }) => {
  const [sure, setSure] = useState(false)
  if (!sure)
    return (
      <button className="btn btn-primary" disabled={disabled} onClick={() => setSure(true)}>
        Create in Linear
      </button>
    )
  return (
    <span className="tkd-confirm">
      <span>Create “{title}” in Linear now?</span>
      <ActionButton
        className="btn btn-primary"
        onClick={() => {
          setSure(false)
          return onCreate()
        }}
      >
        Yes, create it
      </ActionButton>
      <button className="btn" onClick={() => setSure(false)}>
        Not yet
      </button>
    </span>
  )
}

const TicketDraftSheet = ({ draft, running, onEdit, onCreate, onClose }: { draft: TicketDraft; running: boolean; onEdit: () => void; onCreate: () => unknown; onClose: () => void }) => {
  useLockScroll(true)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return createPortal(
    <div className="dialog-backdrop sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="Ticket draft" onClick={(event) => event.stopPropagation()}>
        <header className="sheet-head">
          <div className="sheet-head-text">
            <div className="sheet-meta">
              <span className="sheet-id">New ticket</span>
              <span className="sheet-pill tkd-pill">Draft</span>
              <span className="muted">Not in Linear yet</span>
            </div>
            <h2 className="sheet-title">{draft.title}</h2>
          </div>
          <div className="sheet-tools">
            <button className="btn" disabled={running} onClick={onEdit}>
              Edit
            </button>
            <CreateButton title={draft.title} disabled={running} onCreate={onCreate} />
            <button className="sheet-close" onClick={onClose} aria-label="Close" title="Close (Esc)">
              ×
            </button>
          </div>
        </header>
        <div className="sheet-body">
          <div className="sheet-column">
            <section>
              <h3 className="sheet-label">Description</h3>
              <div className="sheet-card sheet-prose">{draft.description.trim() ? <ClaudeText text={draft.description} /> : <p className="muted">The draft has no description.</p>}</div>
            </section>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export const TicketDraftPanel = ({ item, act, step }: { item: WorkView; act: Act; step: Step }) => {
  const draft = item.ticketDraft
  const [edit, setEdit] = useState<TicketDraft | null>(() => (draft ? readTicketEdit(window.localStorage, item.id, draft) : null))
  const [open, setOpen] = useState(() => readOpen(item.id))
  useEffect(() => {
    setEdit(draft ? readTicketEdit(window.localStorage, item.id, draft) : null)
  }, [item.id, draft?.title, draft?.description])
  const changeEdit = (next: TicketDraft | null) => {
    setEdit(next)
    if (draft) saveTicketEdit(window.localStorage, item.id, draft, next)
  }
  const changeOpen = (next: boolean) => {
    setOpen(next)
    saveOpen(item.id, next)
  }
  const create = () => {
    changeOpen(false)
    return step({ step: 'create-ticket' })
  }
  const changed = edit !== null && draft !== null && (edit.title !== draft.title || edit.description !== draft.description)
  return (
    <section className="wk-panel">
      <div className="wk-panel-head">
        <h2>Linear ticket</h2>
        <span className="file-spacer" />
        <ActionButton className="btn" disabled={item.running} onClick={() => step({ step: 'idea-ticket' })}>
          {draft ? 'Draft again' : 'Draft the ticket'}
        </ActionButton>
      </div>
      {!draft && <p className="muted">When the idea is settled, Claude drafts the ticket. Nothing is created until you press Create.</p>}
      {draft && edit === null && (
        <>
          <div className="tkd-card" role="button" tabIndex={0} title="Open the ticket" onClick={() => changeOpen(true)} onKeyDown={(event) => (event.key === 'Enter' ? changeOpen(true) : undefined)}>
            <div className="sheet-meta">
              <span className="sheet-id">New ticket</span>
              <span className="sheet-pill tkd-pill">Draft</span>
            </div>
            <h3 className="tkd-title">{draft.title}</h3>
            <div className="tkd-preview sheet-prose">{draft.description.trim() ? <ClaudeText text={draft.description} /> : <p className="muted">No description.</p>}</div>
          </div>
          <div className="wk-actions">
            <button className="btn" onClick={() => changeOpen(true)}>
              Open
            </button>
            <button className="btn" disabled={item.running} onClick={() => changeEdit(draft)}>
              Edit
            </button>
            <CreateButton title={draft.title} disabled={item.running} onCreate={create} />
          </div>
        </>
      )}
      {draft && edit !== null && (
        <>
          <input className="wk-input" value={edit.title} onChange={(event) => changeEdit({ ...edit, title: event.target.value })} aria-label="Ticket title" />
          <textarea className="wk-editor wk-editor-small" value={edit.description} onChange={(event) => changeEdit({ ...edit, description: event.target.value })} aria-label="Ticket description" />
          <div className="wk-actions">
            <ActionButton
              className="btn btn-primary"
              disabled={!changed}
              onClick={() =>
                act(() => updateWork(item.id, { ticketDraft: edit })).then((saved) => {
                  if (saved) changeEdit(null)
                })
              }
            >
              Save my edits
            </ActionButton>
            <button className="btn" onClick={() => changeEdit(null)}>
              {changed ? 'Drop my edits' : 'Done'}
            </button>
          </div>
        </>
      )}
      {draft && open && (
        <TicketDraftSheet
          draft={draft}
          running={item.running}
          onEdit={() => {
            changeOpen(false)
            changeEdit(draft)
          }}
          onCreate={create}
          onClose={() => changeOpen(false)}
        />
      )}
    </section>
  )
}
