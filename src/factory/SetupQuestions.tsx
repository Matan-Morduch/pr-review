import { useState } from 'react'
import { type Level, rowOf } from './autopilot'
import { type Answers, answersOf, cleanAnswers, firstAnswers, questionsOf, type SetupKind } from './autopilotSetup'
import { call, useResource } from './shell/api'
import { Btn, Label, Segmented } from './ui/kit'
import './setupQuestions.css'

const KEY = 'pr-review.setup-answers'
const LEVEL_TEXT: Record<Level, string> = { self: 'By itself', ask: 'Ask me', never: 'Never' }

const readStored = (): Record<string, unknown> => {
  try {
    const found: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}')
    return typeof found === 'object' && found !== null ? (found as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export const useSetupAnswers = (kind: SetupKind): [Answers, (answers: Answers) => void] => {
  const [all, setAll] = useState(readStored)
  const answers = answersOf(kind, all[kind])
  const change = (next: Answers) => {
    const stored = { ...readStored(), [kind]: next }
    setAll(stored)
    try {
      window.localStorage.setItem(KEY, JSON.stringify(stored))
    } catch {
      return
    }
  }
  return [answers, change]
}

export const forgetSetupAnswers = (kind: SetupKind): void => {
  const { [kind]: _done, ...others } = readStored()
  try {
    window.localStorage.setItem(KEY, JSON.stringify(others))
  } catch {
    return
  }
}

export const saveSetupAnswers = (kind: SetupKind, of: { ticket: string } | { work: string }, answers: Answers): Promise<unknown> =>
  questionsOf(kind).length === 0 ? Promise.resolve() : call('/autopilot/setup', { ...of, kind, answers, remember: true }).then(() => forgetSetupAnswers(kind))

const same = (left: Answers, right: Answers) => JSON.stringify(Object.entries(left).sort()) === JSON.stringify(Object.entries(right).sort())

export const SetupQuestions = ({ kind, answers, onChange, inherits = null }: { kind: SetupKind; answers: Answers; onChange: (answers: Answers) => void; inherits?: string | null }) => {
  const { data } = useResource<{ usual?: Partial<Record<SetupKind, Answers>> }>('/autopilot', 300_000)
  const questions = questionsOf(kind)
  if (inherits) return <p className="sf-muted">It follows the Autopilot of {inherits}.</p>
  if (questions.length === 0) return <p className="sf-muted">Autopilot does nothing by itself on a task: every step is your click.</p>
  const usual = data?.usual?.[kind] ? { ...firstAnswers(kind), ...cleanAnswers(kind, data.usual[kind]) } : null
  return (
    <section className="sf-setup" aria-label="How much may Claude do by itself?">
      <Label>How much may Claude do by itself?</Label>
      {questions.map(({ action, text }) => (
        <div className="sf-setup-row" key={action}>
          <span>{text}</span>
          <Segmented label={text} choices={rowOf(action).levels.map((value) => ({ value, label: LEVEL_TEXT[value] }))} value={answers[action] ?? 'ask'} onChange={(value) => onChange({ ...answers, [action]: value })} />
        </div>
      ))}
      <div className="sf-setup-foot">
        <span className="sf-muted">You can change these any time in Autopilot.</span>
        {usual && !same(usual, answers) && (
          <Btn look="ghost" onClick={() => onChange(usual)}>
            Use my usual
          </Btn>
        )}
      </div>
    </section>
  )
}
