import { useState } from 'react'
import { useResource } from '../shell/api'
import { openMove } from '../move/openMove'
import { Btn, Group, Label, Loading, Mark, NextLine, Pill, Row } from '../ui/kit'
import { MachineSessions, SessionsToggle, useSessionsOpen } from './SessionList'
import { downText, type MachineRow, machineLine, type RunRow } from './activityView'
import { call } from '../shell/api'
import { usePlaces } from '../usePlaces'
import { tried, Trouble, useNow } from './parts'
import { vpnTag } from '../../hub/vpn'

export const MachinesView = ({ runs }: { runs: RunRow[] }) => {
  const now = useNow()
  const { data, error } = useResource<{ machines: MachineRow[] }>('/activity/machines', 30_000)
  const [checked, setChecked] = useState<{ at: typeof data; machines: MachineRow[] } | null>(null)
  const places = usePlaces()
  const machines = (checked?.at === data ? (checked?.machines ?? []) : (data?.machines ?? [])).map((machine) => ({ ...machine, waits: machine.waits.map((name) => places.nameOf(name) || name) }))
  const checkAgain = () => tried(async () => setChecked({ at: data, machines: (await call<{ machines: MachineRow[] }>('/activity/machines?fresh=1')).machines }))
  return (
    <>
      {machines
        .filter((machine) => !machine.reachable)
        .map((machine) => {
          const { title, sub } = downText(machine, runs, now)
          return (
            <NextLine
              key={machine.id}
              tone="stopped"
              text={title}
              sub={sub}
              action={
                <Btn look="primary" busyText="Checking…" onClick={checkAgain}>
                  Check again
                </Btn>
              }
            />
          )
        })}
      <Label>Machines</Label>
      <Trouble error={error} />
      {!data && !error && <Loading>Asking every machine…</Loading>}
      <Group label="Machines">
        {machines.map((machine) => (
          <MachineItem key={machine.id} machine={machine} runs={runs} now={now} checkAgain={checkAgain} />
        ))}
      </Group>
      <div className="sf-card sf-muted">When a machine does not answer, its work waits until it is back, and new work goes to the others. You can also move the work: another machine takes what is on GitHub, and what was not pushed is redone.</div>
    </>
  )
}

const MachineItem = ({ machine, runs, now, checkAgain }: { machine: MachineRow; runs: RunRow[]; now: number; checkAgain: () => unknown }) => {
  const line = machineLine(machine, runs, now)
  const vpn = vpnTag(machine.vpn ?? null, machine.name)
  const rows = machine.reachable && !machine.checking ? (machine.claude ?? []) : []
  const [open, toggle] = useSessionsOpen(machine.id)
  const shown = open && rows.length > 0
  return (
    <>
      <Row
        id={`machine:${machine.id}`}
        tone={line.tone}
        lead={
          <span className="ms-lead">
            {rows.length > 0 ? <SessionsToggle machine={machine.id} name={machine.name} rows={rows} open={shown} onToggle={toggle} /> : <span className="ms-toggle-room" />}
            <Mark tone={line.tone} />
          </span>
        }
        title={line.title}
        pill={
          <>
            <Pill tone={line.tone}>{line.pill}</Pill>
            {vpn && (
              <>
                {' '}
                <Pill tone={vpn.tone}>{vpn.text}</Pill>
              </>
            )}
          </>
        }
        detail={
          vpn?.hint ? (
            <>
              {line.detail}
              <div className="ms-vpn-hint">{vpn.hint}</div>
            </>
          ) : (
            line.detail
          )
        }
        actions={
          <>
            {!machine.reachable && machine.waits.length > 0 && <Btn onClick={() => openMove(`machine:${machine.id}`)}>Move to another machine…</Btn>}
            {machine.reachable && !machine.checking && line.tone !== 'done' && (
              <Btn busyText="Checking…" onClick={checkAgain}>
                Check again
              </Btn>
            )}
          </>
        }
      />
      {shown && <MachineSessions machine={machine.id} name={machine.name} rows={rows} />}
    </>
  )
}
