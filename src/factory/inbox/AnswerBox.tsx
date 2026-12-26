import { useState } from 'react'
import { type InboxRow, withText } from '../inboxTypes'
import { call } from '../shell/api'
import { Btn, LinkBtn, Problem } from '../ui/kit'

const DRAFTS_KEY = 'pr-review.inbox-answers'

const readDrafts = (): Record<string, string> => {
  try {
    return (JSON.parse(window.localStorage.getItem(DRAFTS_KEY) ?? '{}') as Record<string, string>) ?? {}
  } catch {
    return {}
  }
}
const saveDraft = (key: string, text: string) => {
  const { [key]: _old, ...rest } = readDrafts()
  window.localStorage.setItem(DRAFTS_KEY, JSON.stringify(text ? { ...rest, [key]: text } : rest))
}

export const AnswerBox = ({ row, onSent }: { row: InboxRow; onSent: () => Promise<void> }) => {
  const [text, setText] = useState(() => readDrafts()[row.key] ?? '')
  const [error, setError] = useState<string | null>(null)
  const request = row.primary.request
  if (!request) return null
  const send = async () => {
    setError(null)
    try {
      const filled = withText(request, text.trim())
      await call(filled.path.replace(/^\/api/, ''), filled.body, filled.method)
      saveDraft(row.key, '')
      await onSent()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }
  return (
    <div className="sf-inbox-answer">
      <textarea
        autoFocus
        rows={3}
        aria-label="Your answer"
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          saveDraft(row.key, event.target.value)
        }}
      />
      <Problem>{error}</Problem>
      <div className="sf-sheet-actions">
        {row.primary.href && (
          <LinkBtn look="ghost" href={row.primary.href}>
            Open it instead
          </LinkBtn>
        )}
        <Btn disabled={!text.trim()} onClick={send}>
          Send answer
        </Btn>
      </div>
    </div>
  )
}
