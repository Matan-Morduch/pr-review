import type { TerminalQuestion } from '../../hub/terminals'

export interface Said {
  picked: string[]
  own: string
}

export const nothingSaid = (questions: readonly TerminalQuestion[]): Said[] => questions.map(() => ({ picked: [], own: '' }))

// The choice in full, and your own words after it, so either is enough and both together are clear.
export const wordsOf = ({ picked, own }: Said) => [picked.join(', '), own.trim()].filter(Boolean).join('. ')

export const Question = ({ entry, name, said, change }: { entry: TerminalQuestion; name: string; said: Said; change: (said: Said) => void }) => {
  const pick = (label: string, on: boolean) => change({ ...said, picked: entry.many ? (on ? [...said.picked, label] : said.picked.filter((other) => other !== label)) : [label] })
  return (
    <fieldset className="sf-part-question">
      <legend>{entry.question}</legend>
      {entry.options.map((option) => (
        <label key={option.label}>
          <input type={entry.many ? 'checkbox' : 'radio'} name={name} checked={said.picked.includes(option.label)} onChange={(event) => pick(option.label, event.target.checked)} />
          <span>
            <b>{option.label}</b>
            {option.detail && <small className="sf-muted">{option.detail}</small>}
          </span>
        </label>
      ))}
      <textarea rows={2} value={said.own} aria-label={`Your own words: ${entry.question}`} placeholder={entry.options.length > 0 ? 'Or say it in your own words' : 'Your answer'} onChange={(event) => change({ ...said, own: event.target.value })} />
    </fieldset>
  )
}
