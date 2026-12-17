import { useEffect, useRef, useState } from 'react'
import type { OpenQuestion } from '../../hub/openQuestions'
import { useNames } from '../../hub/useNames'
import { call } from '../shell/api'
import { Btn, Mark } from '../ui/kit'
import { NamedTicket } from '../ui/ProjectPath'
import { usePlaces } from '../usePlaces'
import { questionHeading, questionNote, questionPlain } from './openQuestion'
import { useKept } from './store'
import './openQuestions.css'

const QUESTIONS_ID = 'open-questions'

const answer = (question: OpenQuestion, body: Record<string, unknown>) => call(`/orchestrator/question?ticket=${encodeURIComponent(question.project)}`, { id: question.id, ...body })

const Question = ({ question, showTicket, saved }: { question: OpenQuestion; showTicket: boolean; saved: () => Promise<void> }) => {
  const places = usePlaces()
  const { nameOf } = useNames()
  const [own, setOwn] = useKept(question.id, 'own-answer', '')
  const [writing, setWriting] = useState(own !== '')
  const projectName = nameOf(question.project, places.of(question.project).project?.name ?? '')
  const about = places.of(question.ticket, question.project)
  const send = async (body: Record<string, unknown>) => {
    await answer(question, body)
    setOwn('')
    await saved()
  }
  const note = questionNote(question)
  return (
    <section className="sf-ask sf-question" aria-label={`Open question about ${question.ticket}`}>
      <div>
        <Mark tone="you" /> <b>{questionHeading(question, projectName)}</b>
        {note && <small className="sf-muted"> · {note}</small>}
      </div>
      {showTicket && <NamedTicket id={question.ticket} name={nameOf(question.ticket, (about.sub ?? about.project)?.name ?? '')} />}
      <div className="sf-ask-text sf-question-text">{question.text}</div>
      <p className="sf-question-plain sf-muted">{questionPlain(question, nameOf(question.ticket, (about.sub ?? about.project)?.name ?? ''))}</p>
      <div className="sf-card-actions">
        {question.options.map((option) => (
          <Btn key={option.key} className="sf-answer-option" look={option.key === question.recommended ? 'primary' : 'plain'} title={option.text} busyText="Sending…" onClick={() => send({ choice: option.key })}>
            {option.key}: {option.text}
            {option.key === question.recommended ? ' (recommended)' : ''}
          </Btn>
        ))}
        {!writing && (
          <Btn look="ghost" onClick={() => setWriting(true)}>
            {question.options.length > 0 ? 'Answer in my words' : 'Answer'}
          </Btn>
        )}
        <Btn look="ghost" title="It leaves without a message to the lead" onClick={() => send({ dismiss: true })}>
          Not needed any more
        </Btn>
      </div>
      {writing && (
        <div className="sf-question-own">
          <textarea rows={2} value={own} placeholder="Your answer goes to the lead as your message" onChange={(event) => setOwn(event.target.value)} />
          <div className="sf-card-actions">
            <Btn look="ghost" onClick={() => (setOwn(''), setWriting(false))}>
              Cancel
            </Btn>
            <Btn look="primary" disabled={!own.trim()} busyText="Sending…" onClick={() => send({ text: own })}>
              Send to the lead
            </Btn>
          </div>
        </div>
      )}
    </section>
  )
}

// On a project page every question of the project, each with its ticket; on a ticket's page the ones about it.
export const OpenQuestions = ({ questions, list, heading = list, saved, opened = 0 }: { questions: readonly OpenQuestion[]; list: boolean; heading?: boolean; saved: () => Promise<void>; opened?: number }) => {
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    if (opened === 0) return
    card.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    card.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [opened])
  return questions.length === 0 ? null : (
    <section ref={card} id={QUESTIONS_ID} className="sf-card sf-questions" aria-label="Open questions">
      {heading && <h3>Open questions</h3>}
      {questions.map((question) => (
        <Question key={question.id} question={question} showTicket={list} saved={saved} />
      ))}
    </section>
  )
}
