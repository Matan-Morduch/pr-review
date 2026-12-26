import { useState } from 'react'
import { type ActionId, type Level, type Levels, rowOf } from '../autopilot'
import type { WorkHours } from '../sendQueue'
import { call, useResource } from '../shell/api'
import { Btn, Group, Label, Loading, Pill, Row, Segmented, Switch, Trouble } from '../ui/kit'
import { daysText, HoursSheet } from './HoursSheet'
import { FormSheet, saveOr } from './parts'

interface Autopilot {
  paused: string | null
  workHours: WorkHours
  onForNew: boolean
  standalone: { on: boolean; levels: Levels }
}

type Change = Partial<{ onForNew: boolean; standalone: { on?: boolean; levels?: Partial<Levels> } }>
type Standalone = NonNullable<Change['standalone']>

const LEVEL_NAME: Record<Level, string> = { self: 'By itself', ask: 'Ask me', never: 'Never' }
// The other rows do nothing for a bug without a feature yet, so they are not offered.
const STANDALONE_ROWS: { id: ActionId; title: string; readOnly?: true }[] = [
  { id: 'investigate', title: 'Investigate alerts with no feature', readOnly: true },
  { id: 'run-command', title: 'Run commands for me' },
]

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

const ConfirmSheet = ({ text, save, onClose }: { text: string; save: () => Promise<unknown>; onClose: () => void }) => (
  <FormSheet title="What this does right now" onSave={save} onClose={onClose}>
    <p>It {text}.</p>
  </FormSheet>
)

export const AutopilotSettings = () => {
  const { data, error, reload } = useResource<Autopilot>('/autopilot')
  const [open, setOpen] = useState(false)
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
  const { paused, workHours, onForNew, standalone } = data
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
          title="Work hours"
          detail={`${daysText(workHours.days)}, ${workHours.from} to ${workHours.to} · messages to people wait for them`}
          actions={
            <Btn onClick={() => setOpen(true)} aria-label="Change the work hours">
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
      {open && <HoursSheet hours={workHours} onSaved={reload} onClose={() => setOpen(false)} />}
      {asking && <ConfirmSheet text={asking.text} save={() => put({ standalone: asking.standalone })} onClose={() => setAsking(null)} />}
    </>
  )
}
