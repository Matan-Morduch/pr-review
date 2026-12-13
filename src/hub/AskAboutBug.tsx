import { ActionButton } from '../components/ActionButton'
import { ClaudeAnswer } from '../components/ClaudeAnswer'
import { useEffect, useRef, useState } from 'react'
import type { JobView } from '../api'
import { ClaudeText } from '../components/Markdown'
import { BUG_TALK, chatOf, type JobRequest } from './jobs'

interface Props {
  bug: string
  context: string
  jobs: JobView[]
  ask: (request: JobRequest) => unknown
}

export const AskAboutBug = ({ bug, context, jobs, ask }: Props) => {
  const [draft, setDraft] = useState('')
  const [sent, setSent] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const turns = chatOf(bug, jobs)
  const waiting = turns.some((turn) => turn.answer === null) || (sent !== null && !turns.some((turn) => turn.question === sent))
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [turns.length, waiting])
  const send = () => {
    const message = draft.trim()
    if (!message || waiting) return
    setSent(message)
    setDraft('')
    return ask({ kind: 'chat', subject: BUG_TALK, input: { bug, message, context } })
  }
  return (
    <div className="ap-chat claude-chat">
      {turns.length === 0 && !waiting && <p className="ap-chat-empty">Ask anything about this bug. One Claude conversation holds every bug question of this project; it answers only and changes nothing.</p>}
      {turns.map((turn) => (
        <div key={turn.id} className="ap-turn">
          <div className="ap-bubble ap-bubble-me">{turn.question}</div>
          {turn.answer === null ? (
            <div className="ap-bubble ap-bubble-claude ap-typing">
              <span className="spinner" /> Claude is thinking…
            </div>
          ) : (
            <div className={turn.state === 'failed' ? 'ap-bubble ap-bubble-claude ap-bubble-failed' : 'ap-bubble ap-bubble-claude'}>
              {turn.stopped ? 'Stopped.' : <ClaudeAnswer text={turn.answer || 'No answer.'} />}
            </div>
          )}
        </div>
      ))}
      {sent !== null && !turns.some((turn) => turn.question === sent) && (
        <div className="ap-turn">
          <div className="ap-bubble ap-bubble-me">{sent}</div>
          <div className="ap-bubble ap-bubble-claude ap-typing">
            <span className="spinner" /> Sending…
          </div>
        </div>
      )}
      <div ref={end} />
      <div className="ap-compose">
        <textarea
          value={draft}
          rows={1}
          placeholder="Ask Claude about this bug"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              send()
            }
          }}
          aria-label="Your question"
        />
        <ActionButton className="ap-send" disabled={waiting || draft.trim() === ''} onClick={send} aria-label="Send" title="Send (Enter)">
          ↑
        </ActionButton>
      </div>
    </div>
  )
}
