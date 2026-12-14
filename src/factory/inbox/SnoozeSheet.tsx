import { useState } from 'react'
import { latestSnooze, snoozeChoices, toLocalInput } from '../../hub/snooze'
import { Btn, Sheet } from '../ui/kit'

export const SnoozeSheet = ({ title, snooze, onClose }: { title: string; snooze: (until: string, label: string) => Promise<unknown>; onClose: () => void }) => {
  const [now] = useState(() => new Date())
  const [own, setOwn] = useState('')
  const time = own ? new Date(own) : null
  const good = time !== null && time > now && time <= latestSnooze(now)
  const pick = (until: string, label: string) => snooze(until, label).then(onClose)
  return (
    <Sheet
      title="Snooze until…"
      onClose={onClose}
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn look="primary" disabled={!good} onClick={() => time && pick(time.toISOString(), time.toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }))}>
            Snooze
          </Btn>
        </>
      }
    >
      <span className="sf-muted">{title}</span>
      <div className="sf-snooze-choices" role="group" aria-label="Snooze for">
        {snoozeChoices(now).map((choice) => (
          <Btn key={choice.label} onClick={() => pick(choice.until, choice.label)}>
            {choice.label}
          </Btn>
        ))}
      </div>
      <label className="sf-field">
        <span className="sf-muted">Your own time, up to 7 days</span>
        <input type="datetime-local" value={own} min={toLocalInput(now)} max={toLocalInput(latestSnooze(now))} onChange={(event) => setOwn(event.target.value)} />
      </label>
    </Sheet>
  )
}
