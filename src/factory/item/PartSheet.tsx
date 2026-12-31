import { useState } from 'react'
import type { TerminalQuestion } from '../../hub/terminals'
import { copyText } from '../../lib/copyText'
import type { StackRow } from '../itemTypes'
import { Btn, Sheet, showToast } from '../ui/kit'
import './partSheet.css'

interface Props {
  row: StackRow
  // Asks Claude on the project to go on with the part; null when there is no such conversation.
  goOn: (() => Promise<unknown>) | null
  answer: (ask: string, answers: string[]) => Promise<unknown>
  drop: () => Promise<unknown>
  onClose: () => void
}

interface Said {
  picked: string[]
  own: string
}

export const partName = (row: Pick<StackRow, 'label' | 'title'>) => [row.label, row.title].filter(Boolean).join(' ')

// The choice in full, and your own words after it, so either is enough and both together are clear.
const wordsOf = ({ picked, own }: Said) => [picked.join(', '), own.trim()].filter(Boolean).join('. ')

const Question = ({ entry, name, said, change }: { entry: TerminalQuestion; name: string; said: Said; change: (said: Said) => void }) => {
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

// A part whose Claude works in a terminal of its own: what it asks, answered right here, or why it is stuck and the ways on.
export const PartSheet = ({ row, goOn, answer, drop, onClose }: Props) => {
  const terminal = row.terminal
  // The questions as they were when the sheet opened: a new reading must not swap them under a half-written answer.
  const [asked] = useState(terminal)
  const [said, setSaid] = useState<Said[]>(() => (asked?.questions ?? []).map(() => ({ picked: [], own: '' })))
  const ask = asked?.askId ?? null
  const asks = ask !== null && said.length > 0
  const words = said.map(wordsOf)
  const command = terminal ? `herdr agent attach ${terminal.name}` : ''
  return (
    <Sheet
      title={partName(row)}
      onClose={onClose}
      actions={
        <>
          {row.added && (
            <Btn look="ghost" title="It leaves this list and holds nothing back. Its branch and its terminal stay." busyText="Saving…" onClick={drop}>
              Not needed
            </Btn>
          )}
          <Btn onClick={onClose}>Close</Btn>
          {asks && (
            <Btn look="primary" title="Claude gets it as your message and goes on" disabled={words.some((entry) => !entry)} busyText="Sending…" onClick={() => answer(ask, words)}>
              Send to Claude
            </Btn>
          )}
          {!asks && row.tone !== 'you' && goOn && (
            <Btn look="primary" title="One message to Claude on the project" busyText="Sending…" onClick={goOn}>
              Ask Claude to go on with it
            </Btn>
          )}
        </>
      }
    >
      {asks ? asked?.questions.map((entry, position) => <Question key={entry.question} entry={entry} name={`part-${position}`} said={said[position]} change={(next) => setSaid(said.map((other, index) => (index === position ? next : other)))} />) : <p>{row.detail}</p>}
      {terminal && !asks && (row.tone === 'you' || row.detail.startsWith('Claude stopped')) && (
        <>
          <p className="sf-muted">
            {row.tone === 'you' ? 'The app cannot read what it asks, for example a permission. Answer it' : 'See where it stopped'} in its terminal. On {terminal.machine}, run:
          </p>
          <pre className="sf-code">{command}</pre>
          <Btn onClick={() => copyText(command).then(() => showToast(`Copied: run it in a terminal on ${terminal.machine}`))}>Copy the command</Btn>
        </>
      )}
    </Sheet>
  )
}
