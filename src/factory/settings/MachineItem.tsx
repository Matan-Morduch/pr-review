import { type ReactNode, useState } from 'react'
import { call, useResource } from '../shell/api'
import { SignInButton } from '../signin/SignIn'
import { openMove } from '../move/openMove'
import { Btn, Mark, Pill, Row } from '../ui/kit'
import { MachineSessions, SessionsToggle, useSessionsOpen } from '../activity/SessionList'
import { type MachineRow, machineLine, type RunRow } from '../activity/activityView'
import { usePlaces } from '../usePlaces'
import { tried, useNow } from '../activity/parts'
import { vpnTag } from '../../hub/vpn'
import { cpuParts, cpuText, type MachineShares } from '../../hub/cpuShare'
import type { Priorities } from '../../hub/priority'
import './cpuBar.css'

// How each machine is doing now, by id: what it runs, what waits for it, its VPN and its Claude sessions.
export const useMachineStates = () => {
  const { data, error } = useResource<{ machines: MachineRow[] }>('/activity/machines', 30_000)
  const activity = useResource<{ runs: RunRow[] }>('/activity', 30_000)
  const [checked, setChecked] = useState<{ at: typeof data; machines: MachineRow[] } | null>(null)
  const places = usePlaces()
  const machines = (checked?.at === data ? (checked?.machines ?? []) : (data?.machines ?? [])).map((machine) => ({ ...machine, waits: machine.waits.map((name) => places.nameOf(name) || name) }))
  const checkAgain = () => tried(async () => setChecked({ at: data, machines: (await call<{ machines: MachineRow[] }>('/activity/machines?fresh=1')).machines }))
  return { of: new Map(machines.map((machine) => [machine.id, machine])), error, checkAgain, runs: activity.data?.runs ?? [] }
}

// Which project uses how much of the CPU, as a bar with the same in words. Nothing while the machine did not say.
const CpuNow = ({ machine }: { machine: MachineRow }) => {
  const { data } = useResource<{ projects: Priorities; machines: Record<string, MachineShares> }>('/priorities')
  const places = usePlaces()
  if (!machine.cpuNow || !data || machine.checking || !machine.reachable) return null
  return (
    <div className="cpu-now">
      <div className="cpu-bar" aria-hidden="true">
        {cpuParts(machine.cpuNow, data.projects).map((part) => (
          <span key={part.key} className={part.level} style={{ width: `${part.percent}%` }} />
        ))}
      </div>
      <div>{cpuText(machine.cpuNow, data.projects, places.nameOf, data.machines[machine.id])}</div>
    </div>
  )
}

interface Props {
  machine: MachineRow
  runs: RunRow[]
  checkAgain: () => unknown
  // What is set for it, under how it is doing.
  about: ReactNode
  pill?: ReactNode
  buttons: ReactNode
}

export const MachineItem = ({ machine, runs, checkAgain, about, pill, buttons }: Props) => {
  const now = useNow()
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
            )}{' '}
            {pill}
          </>
        }
        detail={
          <>
            {line.detail}
            {vpn?.hint && <div className="ms-vpn-hint">{vpn.hint}</div>}
            <CpuNow machine={machine} />
            <div>{about}</div>
          </>
        }
        actions={
          <>
            {!machine.reachable && machine.waits.length > 0 && <Btn onClick={() => openMove(`machine:${machine.id}`)}>Move to another machine…</Btn>}
            {!machine.checking && machine.signIns?.map((kind) => <SignInButton key={kind} kind={kind} machine={machine.id} machineName={machine.name} onDone={checkAgain} />)}
            {!machine.checking && line.tone !== 'done' && (
              <Btn busyText="Checking…" onClick={checkAgain}>
                Check again
              </Btn>
            )}
            {buttons}
          </>
        }
      />
      {shown && <MachineSessions machine={machine.id} name={machine.name} rows={rows} />}
    </>
  )
}
