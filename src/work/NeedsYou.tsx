import { type ReactNode, useEffect, useState } from 'react'
import { openDecisions, type DecisionSet, unsentDecisions } from './decisions'
import { pickedOf } from './decisionPick'
import { ActionButton } from '../components/ActionButton'
import { readText, saveText, WORK_ANSWERS } from './localText'
import type { Question } from './work'

export const NeedsYou = ({ title, note, children, label = 'Claude needs you' }: { title: string; note?: ReactNode; children: ReactNode; label?: string }) => (
  <section className="needs-you" aria-label={title}>
    <div className="needs-you-head">
      <span className="needs-you-label">{label}</span>
      <h2>{title}</h2>
    </div>
    {note && <p className="needs-you-note">{note}</p>}
    {children}
  </section>
)

export type DecisionReply = { choice: string } | { own: string }

const DecisionCard = ({ question, set, draftKey, sentLabel, onAnswer, extras }: { question: Question; set: DecisionSet; draftKey: string; sentLabel: string; onAnswer: (reply: DecisionReply) => unknown; extras?: ReactNode }) => {
  const answer = set.answers.filter((candidate) => candidate.id === question.id).slice(-1)[0] ?? null
  const key = `${draftKey}:${question.id}`
  const [own, setOwn] = useState(() => readText(window.localStorage, WORK_ANSWERS, key) || answer?.own || '')
  const [writing, setWriting] = useState(Boolean(own) && !answer?.choice)
  const [open, setOpen] = useState(false)
  useEffect(() => saveText(window.localStorage, WORK_ANSWERS, key, answer?.own === own ? '' : own), [key, own, answer?.own])
  const choose = (choice: string) => {
    setWriting(false)
    return onAnswer({ choice })
  }
  const sent = answer !== null && answer.sentAt !== null
  const picked = pickedOf(answer, writing)
  const keptChoice = writing && answer?.choice ? answer.choice : null
  return (
    <div
      className={`wk-qcard${sent ? ' wk-qcard-sent' : ''}${answer ? '' : ' wk-qcard-open'}`}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        const option = question.options.find((candidate) => candidate.key === event.key)
        if (option) choose(option.key)
        if (event.key === String(question.options.length + 1)) setWriting(true)
      }}
    >
      <div className="wk-panel-head">
        <span className="hub-code">{question.id}</span>
        <h3 className="wk-q">{question.question}</h3>
        {question.risky && (
          <span className="needs-you-risky" title="Touches money, customer data or messages to customers">
            check this one
          </span>
        )}
      </div>
      {question.why && <p className="muted">{question.why}</p>}
      {question.options.map((option) => (
        <ActionButton key={option.key} className={`wk-choice${picked === option.key ? ' wk-choice-on' : ''}`} onClick={() => choose(option.key)}>
          <span className="wk-key">{option.key}</span>
          <span>
            <b>{option.label}</b>
            {question.recommended === option.key && <span className="wk-rec"> recommended</span>}
            {option.detail && <span className="muted"> {option.detail}</span>}
          </span>
        </ActionButton>
      ))}
      <div className={`wk-choice${picked === 'own' ? ' wk-choice-on' : ''}`} onClick={() => setWriting(true)}>
        <span className="wk-key">{question.options.length + 1}</span>
        <span className="wk-grow">
          <b>My own answer</b>
          {(writing || answer?.own) && (
            <>
              <textarea className="wk-own" value={own} onChange={(event) => setOwn(event.target.value)} placeholder="In your own words. Claude uses it as you wrote it." aria-label="Your own answer" />
              <ActionButton className="btn btn-sm" disabled={!own.trim() || own.trim() === answer?.own} onClick={() => onAnswer({ own })}>
                {own.trim() === answer?.own ? 'Saved' : 'Use this answer'}
              </ActionButton>
              {keptChoice && <span className="muted"> Your answer stays {keptChoice} until you use this one.</span>}
            </>
          )}
        </span>
      </div>
      <div className="wk-q-foot">
        {question.evidence && (
          <button className="link-button" onClick={() => setOpen((value) => !value)}>
            {open ? 'Hide evidence' : 'Evidence'}
          </button>
        )}
        {extras}
        {sent && <span className="muted">{sentLabel}</span>}
      </div>
      {open && <div className="wk-evidence">{question.evidence}</div>}
    </div>
  )
}

export interface DecisionAction {
  label: string
  run: () => unknown
  disabled?: boolean
  title?: string
}

export const DecisionCards = ({
  set,
  draftKey,
  sentLabel = 'sent',
  running,
  onAnswer,
  onAcceptAll,
  action,
  extras,
  more,
}: {
  set: DecisionSet
  draftKey: string
  sentLabel?: string
  running: boolean
  onAnswer: (id: string, reply: DecisionReply) => unknown
  onAcceptAll: () => unknown
  action: DecisionAction
  extras?: (question: Question) => ReactNode
  more?: ReactNode
}) => {
  const open = openDecisions(set)
  const canAccept = open.some((question) => question.recommended !== null)
  const unsent = unsentDecisions(set)
  return (
    <>
      <div className="needs-you-bar">
        <span className="muted">
          {open.length} open · {unsent} answered, not sent yet
        </span>
        <span className="file-spacer" />
        {canAccept && (
          <ActionButton className="btn" disabled={running} onClick={() => onAcceptAll()} title="Picks Claude's recommended option on every card you have not answered. You still send them yourself.">
            Accept the recommendations
          </ActionButton>
        )}
      </div>
      <p className="muted needs-you-keys">Keys 1 to {Math.max(1, ...set.questions.map((question) => question.options.length)) + 1} pick an answer when a card is focused. The last one is always your own answer.</p>
      {set.questions.map((question) => (
        <DecisionCard key={question.id} question={question} set={set} draftKey={draftKey} sentLabel={sentLabel} onAnswer={(reply) => onAnswer(question.id, reply)} extras={extras?.(question)} />
      ))}
      <div className="wk-actions">
        <ActionButton className="btn btn-primary" disabled={running || action.disabled} onClick={() => action.run()} title={action.title}>
          {action.label}
        </ActionButton>
        {more}
        <span className="muted">Or ask Claude in the chat on the right first.</span>
      </div>
    </>
  )
}

export interface ChoiceOption {
  key: string
  title: string
  text: string
  suggested: boolean
  disabled: boolean
  start: string | null
  needsText?: boolean
  placeholder?: string
  run: (context: string) => unknown
}

export const ActionChoices = ({ options }: { options: ChoiceOption[] }) => {
  const [asking, setAsking] = useState<string | null>(null)
  const [extra, setExtra] = useState('')
  const choose = (option: ChoiceOption) => {
    if (option.start === null) return option.run('')
    setExtra('')
    setAsking(asking === option.key ? null : option.key)
  }
  const submit = (option: ChoiceOption) => {
    if (option.needsText && !extra.trim()) return
    setAsking(null)
    return option.run(extra)
  }
  return (
    <div className="wk-list">
      {options.map((option, index) => (
        <div key={option.key} className={asking === option.key ? 'wk-option-group wk-option-open' : 'wk-option-group'}>
          <ActionButton className={`wk-option${option.suggested ? ' wk-option-on' : ''}`} disabled={option.disabled} onClick={() => choose(option)} aria-expanded={option.start ? asking === option.key : undefined}>
            <span className="wk-key">{index + 1}</span>
            <span className="wk-option-text">
              <span className="wk-option-title">
                {option.title}
                {option.suggested && <span className="wk-suggested">Claude suggests</span>}
              </span>
              <span className="muted">{option.text}</span>
            </span>
            <span className="wk-chevron" aria-hidden="true">
              {asking === option.key ? '⌄' : '›'}
            </span>
          </ActionButton>
          {asking === option.key && option.start && (
            <form
              className="wk-option-context"
              onSubmit={(event) => {
                event.preventDefault()
                submit(option)
              }}
            >
              <textarea
                autoFocus
                value={extra}
                onChange={(event) => setExtra(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault()
                    submit(option)
                  }
                  if (event.key === 'Escape') setAsking(null)
                }}
                rows={3}
                placeholder={option.placeholder ?? 'Anything Claude should know for this step? Optional.'}
                aria-label={`Your context for ${option.title}`}
              />
              <div className="wk-actions">
                <ActionButton className="btn btn-primary" disabled={option.needsText === true && !extra.trim()} onClick={() => submit(option)}>
                  {option.start}
                </ActionButton>
                <button className="btn" type="button" onClick={() => setAsking(null)}>
                  Cancel
                </button>
                <span className="muted">⌘↩ to start</span>
              </div>
            </form>
          )}
        </div>
      ))}
    </div>
  )
}
