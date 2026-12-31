import { copyText } from '../../lib/copyText'
import type { StackRow } from '../itemTypes'
import { Btn, Sheet, showToast } from '../ui/kit'

interface Props {
  row: StackRow
  // Asks Claude on the project to go on with the part; null when there is no such conversation.
  goOn: (() => Promise<unknown>) | null
  drop: () => Promise<unknown>
  onClose: () => void
}

export const partName = (row: Pick<StackRow, 'label' | 'title'>) => [row.label, row.title].filter(Boolean).join(' ')

// A part whose Claude works in a terminal of its own: what it asks or why it is stuck, and the ways on.
export const PartSheet = ({ row, goOn, drop, onClose }: Props) => {
  const terminal = row.terminal
  const asks = terminal !== undefined && row.tone === 'you'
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
          {!asks && goOn && (
            <Btn look="primary" title="One message to Claude on the project" busyText="Sending…" onClick={goOn}>
              Ask Claude to go on with it
            </Btn>
          )}
        </>
      }
    >
      {terminal && terminal.questions.length > 0 ? (
        terminal.questions.map((entry) => (
          <div key={entry.question}>
            <p>{entry.question}</p>
            <ul>
              {entry.options.map((option) => (
                <li key={option}>{option}</li>
              ))}
            </ul>
          </div>
        ))
      ) : (
        <p>{row.detail}</p>
      )}
      {terminal && (asks || row.detail.startsWith('Claude stopped')) && (
        <>
          <p className="sf-muted">{asks ? 'Answer it' : 'See where it stopped'} in its terminal. On {terminal.machine}, run:</p>
          <pre className="sf-code">{command}</pre>
          <Btn onClick={() => copyText(command).then(() => showToast(`Copied: run it in a terminal on ${terminal.machine}`))}>Copy the command</Btn>
        </>
      )}
    </Sheet>
  )
}
