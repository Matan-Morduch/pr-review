import { useState } from 'react'
import type { WorkHours } from '../sendQueue'
import { call } from '../shell/api'
import { Chips } from '../ui/kit'
import { Field, FormSheet } from './parts'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const daysText = (days: number[]): string => {
  const inRow = days.length > 2 && days.every((day, at) => at === 0 || day === days[at - 1] + 1)
  return inRow ? `${DAYS[days[0]]} to ${DAYS[days[days.length - 1]]}` : days.map((day) => DAYS[day]).join(', ')
}

export const hoursTitle = ({ from, to }: WorkHours): string => `Send messages to other people only between ${from} and ${to}`
export const hoursNote = ({ days }: WorkHours): string => `${days.length === 7 ? 'Every day' : daysText(days)}. Claude keeps working at night. Anything it wants to tell a teammate waits until morning.`

export const HoursSheet = ({ hours, onSaved, onClose }: { hours: WorkHours; onSaved: () => unknown; onClose: () => void }) => {
  const [days, setDays] = useState(new Set(hours.days.map(String)))
  const [from, setFrom] = useState(hours.from)
  const [to, setTo] = useState(hours.to)
  return (
    <FormSheet title="When may messages go out?" canSave={days.size > 0 && from !== '' && to !== '' && from < to} onSave={() => call('/autopilot', { workHours: { days: [...days].map(Number).sort(), from, to } }, 'PUT').then(onSaved)} onClose={onClose}>
      <p className="sf-muted">Messages that Autopilot writes to other people by itself wait for these times. Claude keeps working. Times are in {hours.zone}.</p>
      <Chips
        label="Days"
        choices={DAYS.map((label, day) => ({ value: String(day), label }))}
        on={days}
        onToggle={(day) => setDays(new Set(days.has(day) ? [...days].filter((one) => one !== day) : [...days, day]))}
      />
      <div className="sf-two">
        <Field label="From">
          <input type="time" value={from} onChange={(event) => setFrom(event.target.value)} />
        </Field>
        <Field label="To">
          <input type="time" value={to} onChange={(event) => setTo(event.target.value)} />
        </Field>
      </div>
    </FormSheet>
  )
}
