import type { StackRow } from '../itemTypes'
import { SessionSheet } from '../session/SessionSheet'
import { Btn, Sheet } from '../ui/kit'

interface Props {
  row: StackRow
  // Asks Claude on the project to go on with the part; null when there is no such conversation.
  goOn: (() => Promise<unknown>) | null
  drop: () => Promise<unknown>
  onChange: () => unknown
  onClose: () => void
}

export const partName = (row: Pick<StackRow, 'label' | 'title'>) => [row.label, row.title].filter(Boolean).join(' ')

// A part whose Claude works in a session of its own: what it asks or said last, answered right here, and the ways on when it is stuck.
export const PartSheet = ({ row, goOn, drop, onChange, onClose }: Props) => {
  const { terminal } = row
  const notNeeded = row.added && (
    <Btn look="ghost" title="It leaves this list and holds nothing back. Its branch and its conversation stay." busyText="Saving…" onClick={drop}>
      Not needed
    </Btn>
  )
  const lead = goOn && (
    <Btn look="primary" title="One message to Claude on the project, which looks at the branch and goes on" busyText="Sending…" onClick={goOn}>
      Ask Claude on the project
    </Btn>
  )
  if (!terminal)
    return (
      <Sheet
        title={partName(row)}
        onClose={onClose}
        actions={
          <>
            {notNeeded}
            <Btn onClick={onClose}>Close</Btn>
            {row.tone !== 'you' && lead}
          </>
        }
      >
        <p>{row.detail}</p>
      </Sheet>
    )
  return (
    <SessionSheet
      title={partName(row)}
      machine={terminal.at}
      machineName={terminal.machine}
      name={terminal.name}
      detail={row.detail}
      known={terminal.askId && terminal.questions.length > 0 ? { id: terminal.askId, questions: terminal.questions } : null}
      others={
        <>
          {notNeeded}
          {goOn && row.tone !== 'you' && (
            <Btn look="ghost" title="Claude on the project takes this part over from its branch. The conversation here stays as it is." busyText="Sending…" onClick={goOn}>
              Give it to Claude on the project
            </Btn>
          )}
        </>
      }
      closed={{ text: goOn ? 'Its conversation is closed, so nothing can be sent to it. Claude on the project can go on from its branch.' : 'Its conversation is closed, so nothing can be sent to it.', action: <>{notNeeded}{lead}</> }}
      onChange={onChange}
      onClose={onClose}
    />
  )
}
