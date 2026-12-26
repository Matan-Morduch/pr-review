import { type KeyboardEvent, useState } from 'react'
import { updateWork, type WorkView } from '../../api'
import { decisionsOf, type DecisionScope } from '../../work/decisions'
import { WORK_ANSWERS } from '../../work/localText'
import type { Audit, Question } from '../../work/work'
import { Btn, Label, Pill, showToast, told } from '../ui/kit'
import { Board } from './ReadingPanel'
import { useKeptText } from './store'
import { checkPurpose } from '../../work/auditWords'
import { copyText } from '../../lib/copyText'

// One key per scope, the same as before the redesign.
const draftKeyOf = (id: string, scope: DecisionScope) => (scope === 'clarify' ? id : `${id}:${scope}`)

const Card = ({ work, scope, question, place, again = false, saved }: { again?: boolean; work: WorkView; scope: DecisionScope; question: Question; place: string; saved: () => Promise<void> }) => {
  const answer = decisionsOf(work, scope).answers.findLast((candidate) => candidate.id === question.id) ?? null
  const [own, setOwn] = useKeptText(WORK_ANSWERS, `${draftKeyOf(work.id, scope)}:${question.id}`, answer?.own ?? '')
  const [writing, setWriting] = useState(Boolean(own) && !answer?.choice)
  const board = work.design.find((candidate) => candidate.name === question.board)
  const copy = () => copyText(`${question.question}\n\n${question.options.map((option) => `${option.key}. ${option.label}`).join('\n')}`).then(() => showToast('Copied for Linear. Nothing was posted.'))
  // An answer Claude already has can be changed: it then waits to be sent like a new one.
  const sent = answer !== null && answer.sentAt !== null && !again
  const give = async (reply: { choice: string } | { own: string }) => {
    await updateWork(work.id, { scope, answer: { id: question.id, ...reply } })
    await saved()
  }
  const choose = (key: string) => {
    setWriting(false)
    void told(() => give({ choice: key }))
  }
  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    if (sent || event.metaKey || event.ctrlKey || event.altKey || (event.target as Element).matches('textarea, input')) return
    const at = Number(event.key) - 1
    if (question.options[at]) choose(question.options[at].key)
    else if (at === question.options.length) setWriting(true)
    else return
    event.preventDefault()
  }
  return (
    <section className="sf-card" aria-label={question.question} data-card={question.id} tabIndex={sent ? undefined : 0} onKeyDown={onKey}>
      <div className="sf-section-head">
        {question.risky && <Pill tone="you">check this one</Pill>}
        <h3>{question.question}</h3>
        <span className="sf-right sf-muted">{sent ? 'answered' : place}</span>
      </div>
      {question.why && <div className="sf-row-detail">{question.why}</div>}
      <div className="sf-options" role="radiogroup" aria-label={question.question}>
        {question.options.map((option, at) => (
          <button
            key={option.key}
            type="button"
            role="radio"
            className="sf-option"
            disabled={sent}
            aria-checked={!writing && answer?.choice === option.key}
            onClick={() => choose(option.key)}
          >
            <i aria-hidden />
            <small className="sf-muted" aria-hidden>
              {at + 1}
            </small>
            <span>
              {option.label} {question.recommended === option.key && <Pill tone="moving">Recommended</Pill>}
              {option.detail && <span className="sf-row-detail"> {option.detail}</span>}
            </span>
          </button>
        ))}
        <button type="button" role="radio" className="sf-option" disabled={sent} aria-checked={writing || Boolean(answer?.own)} onClick={() => setWriting(true)}>
          <i aria-hidden />
          <small className="sf-muted" aria-hidden>
            {question.options.length + 1}
          </small>
          <span>My own answer…</span>
        </button>
      </div>
      {(writing || answer?.own) && !sent && (
        <>
          <textarea value={own} onChange={(event) => setOwn(event.target.value)} autoFocus={writing} aria-label="Your own answer" placeholder="In your own words" />
          <div className="sf-card-actions">
            <Btn disabled={!own.trim() || own.trim() === answer?.own} onClick={() => give({ own })}>
              {answer?.own && own.trim() === answer.own ? 'Saved' : 'Use this answer'}
            </Btn>
          </div>
        </>
      )}
      {board && <Board work={work} board={board} />}
      <div className="sf-flush">
        <Btn look="ghost" title="The question and its options, to ask somebody in Linear or Slack" onClick={copy}>
          Copy for Linear
        </Btn>
      </div>
      {question.evidence && (
        <details>
          <summary className="sf-muted">Evidence</summary>
          {question.evidence}
        </details>
      )}
    </section>
  )
}

export const Cards = ({ work, scope, send, saved }: { send: { label: string; run: () => unknown } | null; work: WorkView; scope: DecisionScope; saved: () => Promise<void> }) => {
  const set = decisionsOf(work, scope)
  // A changed answer stands after the one that was sent, so the last one counts.
  const isSent = (question: Question) => Boolean(set.answers.findLast((answer) => answer.id === question.id)?.sentAt)
  const [changing, setChanging] = useState<string | null>(null)
  const open = set.questions.filter((question) => !isSent(question))
  const answered = set.questions.filter(isSent)
  if (set.questions.length === 0) return null
  return (
    <div id={`cards-${scope}`} className="sf-cards">
      {open.map((question, index) => (
        <Card key={question.id} work={work} scope={scope} question={question} place={`${index + 1} of ${open.length}`} saved={saved} />
      ))}
      {open.some((question) => question.recommended && !set.answers.some((answer) => answer.id === question.id)) && (
        <div className="sf-card-actions">
          <Btn onClick={() => updateWork(work.id, { scope, acceptRecommended: true }).then(saved)}>Take the recommended answers</Btn>
        </div>
      )}
      {send && open.length > 1 && (
        <div className="sf-card-actions">
          <Btn onClick={send.run}>
            {send.label}
          </Btn>
        </div>
      )}
      {answered.length > 0 && (
        <details>
          <summary className="sf-muted">{answered.length} answered</summary>
          {answered.map((question) => {
            const answer = set.answers.findLast((candidate) => candidate.id === question.id)
            if (changing === question.id) return <Card key={question.id} work={work} scope={scope} question={question} place="" again saved={saved} />
            return (
              <p key={question.id}>
                <b>{question.question}</b> <span className="sf-muted">{answer?.own ?? question.options.find((option) => option.key === answer?.choice)?.label}</span>{' '}
                <Btn look="ghost" aria-label={`Change the answer to ${question.question}`} onClick={() => setChanging(question.id)}>
                  Change
                </Btn>
              </p>
            )
          })}
        </details>
      )}
    </div>
  )
}

const AuditCard = ({ work, audit, saved }: { work: WorkView; audit: Audit; saved: () => Promise<void> }) => {
  const [text, setText] = useKeptText(WORK_ANSWERS, `${work.id}:audit:${audit.name}`, audit.answer ?? '')
  return (
    <section className="sf-card" aria-label={`Check: ${checkPurpose(audit.name)}`} data-check>
      <div className="sf-section-head">
        <Pill tone={audit.answer ? 'done' : 'you'}>Needs you</Pill>
        <h3>{checkPurpose(audit.name)}</h3>
        <span className="sf-right sf-muted">{audit.answer ? 'answered' : 'blocks the build'}</span>
      </div>
      {audit.note && <div className="sf-row-detail">{audit.note}</div>}
      <textarea value={text} onChange={(event) => setText(event.target.value)} aria-label={`Your answer to ${checkPurpose(audit.name)}`} placeholder="Your answer. Claude follows it in the build." />
      <div className="sf-card-actions">
        <Btn disabled={!text.trim() || text.trim() === audit.answer} onClick={() => updateWork(work.id, { auditAnswer: { name: audit.name, text } }).then(saved)}>
          {audit.answer && text.trim() === audit.answer ? 'Saved' : 'Answer'}
        </Btn>
      </div>
    </section>
  )
}

export const Audits = ({ work, saved }: { work: WorkView; saved: () => Promise<void> }) => {
  const open = work.audits.filter((audit) => audit.status !== 'pass')
  const passed = work.audits.length - open.length
  if (work.audits.length === 0) return null
  return (
    <>
      <Label>Checks before building{passed > 0 ? ` · ${passed} passed` : ''}</Label>
      {open.map((audit) => (
        <AuditCard key={audit.name} work={work} audit={audit} saved={saved} />
      ))}
    </>
  )
}
