import { createContext, type ReactNode, useCallback, useContext, useState } from 'react'
import { fetchSentFromPr, sendFromPr } from '../api'
import { fromPrKey, splitToOrchestrator } from '../hub/orchestrator'
import { useHub } from '../hub/useHub'
import { closeDraft, draftId, draftText, writeDraft } from '../lib/drafts'
import { useTopic } from '../lib/stream/useTopic'
import { ActionButton } from './ActionButton'
import { ClaudeText } from './Markdown'
import './toOrchestrator.css'

export interface ToOrchestrator {
  ticket: string | null
  name: string
  pr: number
  sent: string[]
  send: (text: string) => Promise<void>
}

export const toOrchestratorOf = ({ ticket, name, pr, sent, onSent }: { ticket: string | null; name: string; pr: number; sent: string[]; onSent: (sent: string[]) => void }): ToOrchestrator => ({
  ticket,
  name,
  pr,
  sent,
  send: async (text) => {
    if (ticket) onSent((await sendFromPr(ticket, pr, text)).sent)
  },
})

export const useToOrchestratorFor = (prKey: string): ToOrchestrator => {
  const { hub } = useHub()
  const pr = Number(prKey.split('#')[1] ?? 0)
  const repo = (prKey.split('#')[0] ?? '').toLowerCase()
  const owner = hub?.projects.find((project) => project.prs.some((candidate) => candidate.number === pr && candidate.repo.toLowerCase() === repo))
  const ticket = owner?.ticket ?? null
  const [sent, setSent] = useState<string[]>([])
  const load = useCallback(() => (ticket ? fetchSentFromPr(ticket).then((answer) => setSent(answer.sent), () => undefined) : undefined), [ticket])
  useTopic(ticket ? ['orchestrators'] : null, load)
  return toOrchestratorOf({ ticket, name: owner?.title ?? '', pr, sent, onSent: setSent })
}

const Context = createContext<ToOrchestrator | null>(null)
export const ToOrchestratorProvider = Context.Provider
export const useToOrchestratorAny = (): ToOrchestrator | null => useContext(Context)
// Only a PR of a project has an orchestrator to write to.
export const useToOrchestrator = (): ToOrchestrator | null => {
  const to = useContext(Context)
  return to?.ticket ? to : null
}

export const answerDraft = (answer: string): string => splitToOrchestrator(answer).text

export const sendAnswer = async (to: ToOrchestrator, text: string): Promise<void> => {
  const message = text.trim()
  if (to.ticket && message) await to.send(message)
}

export const OrchestratorCard = ({ text, to }: { text: string; to: ToOrchestrator }) => {
  const [failed, setFailed] = useState<string | null>(null)
  const sent = to.sent.includes(fromPrKey(to.pr, text))
  return (
    <div className="to-orchestrator">
      <div className="chat-who">
        For {to.ticket ? `Claude on ${to.name || to.ticket}` : 'Claude on the project'}
        <span className="file-spacer" />
        {to.ticket ? (
          sent ? (
            <span className="hub-text-approved">Sent</span>
          ) : (
            <ActionButton
              className="btn"
              busyText="Sending…"
              onClick={() => {
                setFailed(null)
                return to.send(text).catch((failure: unknown) => setFailed(failure instanceof Error ? failure.message : String(failure)))
              }}
            >
              Send to Claude on the project
            </ActionButton>
          )
        ) : (
          <span className="muted">This PR is in no project, so there is nobody to send it to.</span>
        )}
      </div>
      <ClaudeText text={text} />
      {failed && <div className="hub-text-changed">{failed}</div>}
    </div>
  )
}

// A Claude answer with its orchestrator blocks as cards, plus a quiet way to send the answer itself.
export const AnswerToOrchestrator = ({ text, draft, render }: { text: string; draft: string; render: (text: string) => ReactNode }) => {
  const to = useToOrchestrator()
  if (!to) return <>{render(text)}</>
  const { text: said, messages } = splitToOrchestrator(text)
  return (
    <>
      {said && render(said)}
      {messages.map((message, position) => (
        <OrchestratorCard key={position} text={message} to={to} />
      ))}
      <SendAnswerLink text={said} draft={draft} to={to} />
    </>
  )
}

const SendAnswerLink = ({ text, draft, to }: { text: string; draft: string; to: ToOrchestrator }) => {
  const id = draftId('to-orchestrator', draft)
  const [open, setOpen] = useState(() => draftText(id) !== null)
  const [value, setValue] = useState(() => draftText(id) ?? text)
  const [failed, setFailed] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  if (!text.trim()) return null
  const close = () => {
    closeDraft(id)
    setOpen(false)
  }
  if (!open) {
    return (
      <div className="chat-actions">
        {done || to.sent.includes(fromPrKey(to.pr, text)) ? (
          <span className="muted">Sent to Claude on the project</span>
        ) : (
          <button
            className="link-button"
            title={`Write to Claude on ${to.name || to.ticket}, starting from this answer`}
            onClick={() => {
              setValue(text)
              writeDraft(id, text)
              setOpen(true)
            }}
          >
            Tell Claude on the project
          </button>
        )}
      </div>
    )
  }
  return (
    <div className="to-orchestrator">
      <div className="chat-who">To Claude on {to.name || to.ticket}</div>
      <div className="composer">
        <textarea
          autoFocus
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            writeDraft(id, event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') close()
          }}
        />
        <div className="composer-actions">
          {failed && <span className="composer-blocked">{failed}</span>}
          <button className="link-button" onClick={close}>
            Cancel
          </button>
          <ActionButton
            className="btn"
            busyText="Sending…"
            disabled={!value.trim()}
            onClick={() => {
              setFailed(null)
              return sendAnswer(to, value).then(
                () => {
                  setDone(true)
                  close()
                },
                (failure: unknown) => setFailed(failure instanceof Error ? failure.message : String(failure)),
              )
            }}
          >
            Send
          </ActionButton>
        </div>
      </div>
    </div>
  )
}
