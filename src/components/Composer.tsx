import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Menu } from '../factory/ui/kit'
import { closeDraft, draftText, openDraft, takeJustOpened, writeDraft } from '../lib/drafts'
import { keyLabel, keyPressed, keysOf } from '../lib/settings'
import { useOffer } from './pr/useOffer'
import { ActionButton } from './ActionButton'
import './composer.css'

interface Props {
  draft: string
  placeholder?: string
  problem?: string
  note?: string
  onAsk?: (text: string) => unknown
  onAdd: (text: string) => unknown
  onCancel?: () => void
  more?: { label: string; run: (text: string) => unknown }[]
}

const shortcut = (id: 'send' | 'askNow') => (keysOf(id) ? ` ${keyLabel(id)}` : '')

// The two verbs, everywhere you write to Claude. Ask: an answer now, nothing changes. Add to review: goes with the next Send review.
export const Composer = ({ draft, placeholder = 'Ask about it, or write what should change', problem, note, onAsk, onAdd, onCancel, more = [] }: Props) => {
  const [text, setText] = useState(() => draftText(draft) ?? '')
  const [focusOnOpen] = useState(() => takeJustOpened(draft))
  const box = useRef<HTMLDivElement>(null)
  // Opened near the bottom, the browser shows the text field only: its buttons would be under the bar of a phone.
  useEffect(() => {
    if (focusOnOpen) box.current?.scrollIntoView({ block: 'nearest' })
  }, [focusOnOpen])
  const typed = useRef('')
  typed.current = text
  const change = (next: string) => {
    setText(next)
    writeDraft(draft, next)
  }
  const submit = async (action: (text: string) => unknown) => {
    const trimmed = text.trim()
    if (!trimmed) return
    setText('')
    closeDraft(draft)
    if ((await action(trimmed)) !== false) return
    // Not sent: give the words back, unless something new was written meanwhile.
    if (typed.current) return
    setText(trimmed)
    writeDraft(draft, trimmed)
    openDraft(draft)
  }
  const empty = !text.trim()
  const { review: canAdd } = useOffer()
  if (!canAdd && !onAsk) return null
  const onSend = canAdd ? onAdd : onAsk
  return (
    <div className="composer two-verbs" ref={box}>
      <textarea
        autoFocus={focusOnOpen}
        value={text}
        placeholder={canAdd ? placeholder : 'Ask about it. Claude answers and changes nothing'}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (keyPressed('send', event.nativeEvent, 'always') && onSend) void submit(onSend)
          else if (onAsk && keyPressed('askNow', event.nativeEvent, 'always')) void submit(onAsk)
          else if (event.key === 'Escape' && onCancel) {
            closeDraft(draft)
            onCancel()
          }
        }}
      />
      <div className="composer-actions">
        {problem ? <span className="composer-blocked">{problem}</span> : note && <span className="composer-note">{note}</span>}
        {onCancel && (
          <button
            className="link-button"
            onClick={() => {
              closeDraft(draft)
              onCancel()
            }}
          >
            Cancel
          </button>
        )}
        {more.length > 0 && (
          <span className="sf">
            <Menu label="More ways to use this text">
              {more.map((choice) => (
                <button key={choice.label} type="button" disabled={empty} onClick={() => void submit(choice.run)}>
                  {choice.label}
                </button>
              ))}
            </Menu>
          </span>
        )}
        {onAsk && (
          <ActionButton className="btn" onClick={() => submit(onAsk)} disabled={empty} title={`Claude answers now and changes nothing. When its session is busy, a copy of it answers.${shortcut('askNow')}`}>
            Ask<span className="composer-key">{shortcut('askNow')}</span>
          </ActionButton>
        )}
        {canAdd && <ActionButton className="btn" onClick={() => submit(onAdd)} disabled={empty} title="A request for Claude. It goes with your next Send review.">
          Add to review<span className="composer-key">{shortcut('send')}</span>
        </ActionButton>}
      </div>
    </div>
  )
}

export const Suggestions = ({ suggests, onAdd }: { suggests: { text: string; added?: boolean }[]; onAdd: (text: string) => unknown }): ReactNode => {
  const { review: canAdd } = useOffer()
  return suggests.map((entry) => (
    <div className="suggestion" key={entry.text}>
      <span>
        <b>Claude suggests</b> {entry.text.split('`').map((part, at) => (at % 2 === 1 ? <code key={at}>{part}</code> : part))}
      </span>
      {entry.added ? (
        <span className="muted">Added to review</span>
      ) : (
        canAdd && (
          <button className="btn" onClick={() => void onAdd(entry.text)}>
            Add to review
          </button>
        )
      )}
    </div>
  ))
}
