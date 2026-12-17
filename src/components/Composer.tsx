import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Menu } from '../factory/ui/kit'
import { closeDraft, draftText, takeJustOpened, writeDraft } from '../lib/drafts'
import { sendDraft } from '../lib/sendDraft'
import { keyLabel, keyPressed, keysOf } from '../lib/settings'
import { useOffer } from './pr/useOffer'
import { ActionButton } from './ActionButton'
import { BTW_TITLE, composerVerbs } from './composerVerbs'
import './composer.css'

interface Props {
  draft: string
  placeholder?: string
  problem?: string
  note?: string
  onAsk?: (text: string) => unknown
  onAdd?: (text: string) => unknown
  onSend?: (text: string) => unknown
  onCancel?: () => void
  running?: boolean
  more?: { label: string; run: (text: string) => unknown }[]
  words?: { ask?: string; add?: string; askTitle?: string; addTitle?: string }
}

const shortcut = (id: 'send' | 'askNow') => (keysOf(id) ? ` ${keyLabel(id)}` : '')

// On a line of the review: Ask answers now and changes nothing, Add to review goes with the next Send review. In a chat: Send, and Claude tells a question from a request.
export const Composer = ({ draft, placeholder = 'Ask about it, or write what should change', problem, note, onAsk, onAdd, onSend, onCancel, running = false, more = [], words = {} }: Props) => {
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
  const [sending, setSending] = useState(false)
  const [retry, setRetry] = useState<((text: string) => unknown) | null>(null)
  // The words stay in the box until the app took them, so a failed send never loses them.
  const submit = async (action: (text: string) => unknown) => {
    const trimmed = text.trim()
    if (!trimmed || sending) return
    setRetry(null)
    setSending(true)
    const sent = await sendDraft(trimmed, action, () => {
      if (typed.current.trim() !== trimmed) return
      setText('')
      closeDraft(draft)
    })
    setSending(false)
    if (!sent) setRetry(() => action)
  }
  const empty = !text.trim() || sending
  const { review: canAdd } = useOffer()
  const verbs = composerVerbs({ ask: Boolean(onAsk), add: Boolean(onAdd), send: Boolean(onSend), canAdd, running })
  if (!verbs) return null
  const actionOf = { ask: onAsk, add: onAdd, send: onSend, btw: onAsk }
  const primary = actionOf[verbs.primary]
  const shows = (verb: 'ask' | 'add' | 'send' | 'btw') => verbs.buttons.includes(verb)
  const quick = shows('ask') || shows('btw') ? onAsk : undefined
  return (
    <div className="composer two-verbs" ref={box}>
      <textarea
        autoFocus={focusOnOpen}
        value={text}
        readOnly={sending}
        placeholder={verbs.primary === 'ask' ? 'Ask about it. Claude answers and changes nothing' : placeholder}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (keyPressed('send', event.nativeEvent, 'always') && primary) void submit(primary)
          else if (quick && keyPressed('askNow', event.nativeEvent, 'always')) void submit(quick)
          else if (event.key === 'Escape' && onCancel) {
            closeDraft(draft)
            onCancel()
          }
        }}
      />
      <div className="composer-actions">
        {problem || retry ? <span className="composer-blocked">{problem ?? 'Not sent.'}</span> : note && <span className="composer-note">{note}</span>}
        {retry && !sending && (
          <button className="link-button" onClick={() => void submit(retry)}>
            Retry
          </button>
        )}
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
        {shows('ask') && onAsk && (
          <ActionButton className="btn" onClick={() => submit(onAsk)} disabled={empty} title={`${words.askTitle ?? 'Claude answers now and changes nothing. When its session is busy, a copy of it answers.'}${shortcut('askNow')}`}>
            {words.ask ?? 'Ask'}<span className="composer-key">{shortcut('askNow')}</span>
          </ActionButton>
        )}
        {shows('add') && onAdd && (
          <ActionButton className="btn" onClick={() => submit(onAdd)} disabled={empty} title={words.addTitle ?? 'A request for Claude. It goes with your next Send review.'}>
            {words.add ?? 'Add to review'}<span className="composer-key">{shortcut('send')}</span>
          </ActionButton>
        )}
        {shows('btw') && onAsk && (
          <ActionButton className="btn" onClick={() => submit(onAsk)} disabled={empty} title={`${BTW_TITLE}${shortcut('askNow')}`}>
            Btw<span className="composer-key">{shortcut('askNow')}</span>
          </ActionButton>
        )}
        {shows('send') && onSend && (
          <ActionButton className="btn" onClick={() => submit(onSend)} disabled={empty} title={`Claude gets it in this PR’s session: a question is answered, a request is done.${shortcut('send')}`}>
            Send<span className="composer-key">{shortcut('send')}</span>
          </ActionButton>
        )}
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
