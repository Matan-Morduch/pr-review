import { useEffect, useState } from 'react'
import type { ActionName, NextMove } from '../itemTypes'
import { readKept, saveKept, useKept } from './store'

const TAKES_NOTE: ReadonlySet<ActionName> = new Set(['start', 'fix', 'fix-again', 'look-into', 'draft-ticket', 'go-on', 'run-as-you'])

export const takesNote = (next: Pick<NextMove, 'who' | 'action' | 'more'>): boolean => next.who === 'you' && [next.action, ...next.more].some((action) => action !== null && TAKES_NOTE.has(action.do))

export const noteOf = (item: string): string => readKept(item, 'note').trim()

const SENT = 'pr-review:note-sent'

export const clearNote = (item: string) => {
  saveKept(item, 'note', '')
  window.dispatchEvent(new CustomEvent(SENT, { detail: item }))
}

// The note goes with one run. It stays when the run did not start.
export const withNote = async (item: string, start: (note: string) => Promise<boolean>): Promise<boolean> => {
  const isStarted = await start(noteOf(item))
  if (isStarted) clearNote(item)
  return isStarted
}

export const Note = ({ item }: { item: string }) => {
  const [text, setText] = useKept(item, 'note', '')
  const [open, setOpen] = useState(text !== '')
  useEffect(() => {
    const sent = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== item) return
      setText('')
      setOpen(false)
    }
    window.addEventListener(SENT, sent)
    return () => window.removeEventListener(SENT, sent)
  })
  if (!open)
    return (
      <div>
        <button type="button" className="sf-btn ghost sf-flush" onClick={() => setOpen(true)}>
          Add a note for Claude…
        </button>
      </div>
    )
  return (
    <label className="sf-field sf-note">
      <span className="sf-muted">For Claude: goes with the button you press next</span>
      <textarea rows={2} autoFocus={text === ''} value={text} onChange={(event) => setText(event.target.value)} aria-label="A note for Claude" placeholder="For example: only the mobile app, or: keep the old field" />
    </label>
  )
}
