import { useState } from 'react'
import { useResource } from '../shell/api'
import { Btn, Group, Label, Pill, Row } from '../ui/kit'
import { type MachineRow, machineLine, type RunRow } from './activityView'
import { call } from '../shell/api'
import { tried, Trouble, useNow } from './parts'

export const MachinesView = ({ runs }: { runs: RunRow[] }) => {
  const now = useNow()
  const { data, error } = useResource<{ machines: MachineRow[] }>('/activity/machines', 30_000)
  const [checked, setChecked] = useState<{ at: typeof data; machines: MachineRow[] } | null>(null)
  const machines = checked?.at === data ? (checked?.machines ?? []) : (data?.machines ?? [])
  const checkAgain = () => tried(async () => setChecked({ at: data, machines: (await call<{ machines: MachineRow[] }>('/activity/machines?fresh=1')).machines }))
  return (
    <>
      <Label>Machines</Label>
      <Trouble error={error} />
      {!data && !error && <div className="sf-card sf-muted">Asking every machine…</div>}
      <Group label="Machines">
        {machines.map((machine) => {
          const line = machineLine(machine, runs, now)
          return (
            <Row
              key={machine.id}
              id={`machine:${machine.id}`}
              tone={line.tone}
              title={line.title}
              detail={line.detail}
              actions={
                <>
                  <Pill tone={line.tone}>{line.pill}</Pill>
                  {line.tone !== 'done' && (
                    <Btn busyText="Checking…" onClick={checkAgain}>
                      Check again
                    </Btn>
                  )}
                </>
              }
            />
          )
        })}
      </Group>
      <div className="sf-card sf-muted">An unreachable machine is its own state. Its work waits; nothing is shown as an empty list.</div>
    </>
  )
}
