import { useState } from 'react'
import { type ActionId, hasLimit, type Level, type Levels, type Limits, limitsWords, NO_LIMITS, rowOf } from '../autopilot'
import type { WorkHours } from '../sendQueue'
import { call, useResource } from '../shell/api'
import { Btn, Chips, Group, Label, Loading, Pill, Row, Segmented, Switch, Trouble } from '../ui/kit'
import { Field, FormSheet, saveOr } from './parts'

interface Autopilot {
  paused: string | null
  limits: Limits
  workHours: WorkHours
  onForNew: boolean
  standalone: { on: boolean; levels: Levels }
}

type Change = Partial<{ limits: Limits; workHours: Omit<WorkHours, 'zone'>; onForNew: boolean; standalone: { on?: boolean; levels?: Partial<Levels> } }>
type Standalone = NonNullable<Change['standalone']>

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const LEVEL_NAME: Record<Level, string> = { self: 'By itself', ask: 'Ask me', never: 'Never' }
// The other rows do nothing for a bug without a feature yet, so they are not offered.
const STANDALONE_ROWS: { id: ActionId; title: string; readOnly?: true }[] = [
  { id: 'investigate', title: 'Investigate alerts with no feature', readOnly: true },
  { id: 'run-command', title: 'Run commands for me' },
]

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

const HoursSheet = ({ hours, save, onClose }: { hours: WorkHours; save: (change: Change) => Promise<unknown>; onClose: () => void }) => {
  const [days, setDays] = useState(new Set(hours.days.map(String)))
  const [from, setFrom] = useState(hours.from)
  const [to, setTo] = useState(hours.to)
  return (
    <FormSheet title="Work hours" canSave={days.size > 0 && from !== '' && to !== '' && from < to} onSave={() => save({ workHours: { days: [...days].map(Number).sort(), from, to } })} onClose={onClose}>
      <p className="sf-muted">Messages Autopilot writes to people wait for these hours. Times are in {hours.zone}.</p>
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

const LimitsSheet = ({ limits, save, onClose }: { limits: Limits; save: (change: Change) => Promise<unknown>; onClose: () => void }) => {
  const [limited, setLimited] = useState(hasLimit(limits))
  const [runs, setRuns] = useState(String(limits.runsPerDay ?? 60))
  const [budget, setBudget] = useState(String(limits.budgetPerDay ?? 40))
  return (
    <FormSheet
      title="Daily limits"
      canSave={!limited || (Number(runs) >= 1 && Number(budget) >= 1)}
      onSave={() => save({ limits: limited ? { runsPerDay: Number(runs), budgetPerDay: Number(budget) } : NO_LIMITS })}
      onClose={onClose}
    >
      <Row title="Limit Autopilot per day" detail={limited ? 'Reaching a limit pauses Autopilot until midnight' : 'No limit. Autopilot never pauses for runs or cost'} actions={<Switch on={limited} label="Limit Autopilot per day" onChange={setLimited} />} />
      {limited && (
        <>
          <p className="sf-muted">For all projects together. Runs you start yourself do not count. Reaching either pauses Autopilot until midnight and tells you in the Inbox.</p>
          <div className="sf-two">
            <Field label="Runs a day">
              <input type="number" min={1} step={1} value={runs} onChange={(event) => setRuns(event.target.value)} />
            </Field>
            <Field label="Dollars a day">
              <input type="number" min={1} step={1} value={budget} onChange={(event) => setBudget(event.target.value)} />
            </Field>
          </div>
        </>
      )}
    </FormSheet>
  )
}

const ConfirmSheet = ({ text, save, onClose }: { text: string; save: () => Promise<unknown>; onClose: () => void }) => (
  <FormSheet title="What this does right now" onSave={save} onClose={onClose}>
    <p>It {text}.</p>
  </FormSheet>
)

const daysText = (days: number[]) => {
  const inRow = days.length > 2 && days.every((day, at) => at === 0 || day === days[at - 1] + 1)
  return inRow ? `${DAYS[days[0]]} to ${DAYS[days[days.length - 1]]}` : days.map((day) => DAYS[day]).join(', ')
}

export const AutopilotSettings = () => {
  const { data, error, reload } = useResource<Autopilot>('/autopilot')
  const [open, setOpen] = useState<'hours' | 'limits' | null>(null)
  const [asking, setAsking] = useState<{ text: string; standalone: Standalone } | null>(null)
  if (!data) return error ? <Trouble title="Autopilot could not be read." error={error} /> : <Loading />
  const put = async (change: Change) => {
    await call('/autopilot', change, 'PUT')
    await reload()
  }
  // Starting something is shown before it is saved; stopping it is not worth a question.
  const changeStandalone = (standalone: Standalone, mayStart: boolean) =>
    saveOr(
      mayStart
        ? call<{ text: string }>('/autopilot/preview', { on: standalone.on ?? data.standalone.on, levels: { ...data.standalone.levels, ...standalone.levels } }).then(({ text }) => setAsking({ text, standalone }))
        : put({ standalone }),
    )
  const pause = (paused: boolean) => saveOr(call('/autopilot/pause', { paused }).then(reload))
  const { paused, limits, workHours, onForNew, standalone } = data
  return (
    <>
      <Label>Autopilot</Label>
      <Group label="Autopilot">
        <Row
          title="Autopilot for new projects"
          detail={onForNew ? 'On. Read-only actions by themselves, every write asks you first.' : 'Off. A new project starts with every step as your click.'}
          actions={<Switch on={onForNew} label="Autopilot for new projects" onChange={(on) => saveOr(put({ onForNew: on }))} />}
        />
        <Row
          title="Pause all"
          detail={paused ? `Paused at ${clock(paused)} · runs already started finish` : 'One switch for every project. Also in Activity.'}
          actions={
            paused ? (
              <Btn look="primary" onClick={() => pause(false)}>
                Resume
              </Btn>
            ) : (
              <Switch on={false} label="Pause all" onChange={() => pause(true)} />
            )
          }
        />
        <Row
          title="Daily limits"
          detail={hasLimit(limits) ? `${limits.runsPerDay ?? 'Any'} runs and ${limits.budgetPerDay === null ? 'any cost' : `$${limits.budgetPerDay}`} a day, for all projects` : `${limitsWords(limits)}, for all projects`}
          actions={
            <Btn onClick={() => setOpen('limits')} aria-label="Change the daily limits">
              Change
            </Btn>
          }
        />
        <Row
          title="Work hours"
          detail={`${daysText(workHours.days)}, ${workHours.from} to ${workHours.to} · messages to people wait for them`}
          actions={
            <Btn onClick={() => setOpen('hours')} aria-label="Change the work hours">
              Change
            </Btn>
          }
        />
      </Group>
      <Label>Bugs without a feature</Label>
      <Group label="Bugs without a feature">
        <Row
          title="Autopilot for these bugs"
          detail={standalone.on ? 'On, with the levels below' : 'Off. They wait in New for you until you start them.'}
          actions={<Switch on={standalone.on} label="Autopilot for bugs without a feature" onChange={(on) => changeStandalone({ on }, on)} />}
        />
        {STANDALONE_ROWS.map(({ id, title, readOnly }) => (
          <Row
            key={id}
            title={title}
            pill={readOnly && <Pill tone="done">read-only</Pill>}
            actions={
              <Segmented
                label={title}
                value={standalone.levels[id]}
                choices={rowOf(id).levels.map((value) => ({ value, label: LEVEL_NAME[value] }))}
                onChange={(level) => void changeStandalone({ levels: { [id]: level } }, standalone.on && level === 'self')}
              />
            }
          />
        ))}
      </Group>
      {open === 'hours' && <HoursSheet hours={workHours} save={put} onClose={() => setOpen(null)} />}
      {open === 'limits' && <LimitsSheet limits={limits} save={put} onClose={() => setOpen(null)} />}
      {asking && <ConfirmSheet text={asking.text} save={() => put({ standalone: asking.standalone })} onClose={() => setAsking(null)} />}
    </>
  )
}
