import { useEffect, useState } from 'react'
import type { MachineInfo } from '../../api'
import { isReady, loadSummary, type MachineLoad, recommendMachine } from '../../hub/machinePick'
import { type MachineSettings, settingsText } from '../../hub/machineSettings'
import { checkMachineLoads, useMachines } from '../../lib/machines'
import { Btn, Group, Label, Pill, Row, showToast, type Tone } from '../ui/kit'
import { Field, FormSheet, saveOr } from './parts'

const stateOf = (load: MachineLoad | undefined): { tone: Tone; text: string } =>
  !load ? { tone: 'waiting', text: 'checking' } : !load.reachable ? { tone: 'stopped', text: 'no answer' } : isReady(load) ? { tone: 'done', text: 'ready' } : { tone: 'you', text: 'not ready' }

const OrderAndLimit = ({ settings, change }: { settings: MachineSettings; change: (next: MachineSettings) => void }) => (
  <>
    <Field label="Order" note="Used last: work goes here only when every other machine is full or down.">
      <select aria-label="Order" value={settings.useLast ? 'last' : 'normal'} onChange={(event) => change(event.target.value === 'last' ? { ...settings, useLast: true } : { cpuLimit: settings.cpuLimit })}>
        <option value="normal">Normal</option>
        <option value="last">Use last</option>
      </select>
    </Field>
    <Field label="CPU limit %" note="No new work starts while the CPU is at or above this. Leave empty for the usual 90%.">
      <input aria-label="CPU limit %" type="number" min={10} max={100} step={1} value={settings.cpuLimit ?? ''} placeholder="90" onChange={(event) => change({ ...(settings.useLast ? { useLast: true as const } : {}), ...(event.target.value === '' ? {} : { cpuLimit: Number(event.target.value) }) })} />
    </Field>
  </>
)

const AddMachine = ({ add, onClose }: { add: (name: string, host: string, team: boolean, settings: MachineSettings) => Promise<unknown>; onClose: () => void }) => {
  const [name, setName] = useState('')
  const [host, setHost] = useState('')
  const [team, setTeam] = useState(false)
  const [settings, setSettings] = useState<MachineSettings>({})
  return (
    <FormSheet
      title="Add a machine"
      saveText="Add"
      canSave={name.trim() !== '' && host.trim() !== ''}
      onSave={async () => {
        await add(name.trim(), host.trim(), team, settings)
        checkMachineLoads(true)
      }}
      onClose={onClose}
    >
      <Field label="Name">
        <input autoFocus spellCheck={false} value={name} placeholder="homebox" onChange={(event) => setName(event.target.value)} />
      </Field>
      <Field label="ssh host" note={'What you type after "ssh". It needs a clone of the repo, Claude Code and a logged-in gh.'}>
        <input spellCheck={false} value={host} placeholder="user@host" onChange={(event) => setHost(event.target.value)} />
      </Field>
      <Field label="Claude account">
        <select value={team ? 'team' : 'mine'} onChange={(event) => setTeam(event.target.value === 'team')}>
          <option value="mine">Mine</option>
          <option value="team">The team account: reads team designs, investigates alerts</option>
        </select>
      </Field>
      <OrderAndLimit settings={settings} change={setSettings} />
    </FormSheet>
  )
}

const EditMachine = ({ machine, save, onClose }: { machine: MachineInfo; save: (id: string, settings: MachineSettings) => Promise<unknown>; onClose: () => void }) => {
  const [settings, setSettings] = useState<MachineSettings>({ ...(machine.useLast ? { useLast: true as const } : {}), ...(machine.cpuLimit === undefined ? {} : { cpuLimit: machine.cpuLimit }) })
  return (
    <FormSheet
      title={`${machine.name}: order and CPU limit`}
      onSave={async () => {
        await save(machine.id, settings)
        checkMachineLoads(false)
      }}
      onClose={onClose}
    >
      <OrderAndLimit settings={settings} change={setSettings} />
    </FormSheet>
  )
}

export const Machines = () => {
  const machines = useMachines()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<MachineInfo | null>(null)
  useEffect(() => checkMachineLoads(false), [])
  const best = machines.loads ? recommendMachine(machines.loads) : null
  const remove = async (machine: MachineInfo) => {
    if (await saveOr(machines.remove(machine.id))) showToast(`Removed ${machine.name}.`, { label: 'Undo', run: () => saveOr(machines.add(machine.name, machine.host, machine.account === 'team', { useLast: machine.useLast, cpuLimit: machine.cpuLimit })) })
  }
  return (
    <>
      <div className="sf-line">
        <Label>Machines</Label>
        <span className="sf-right">
          <Btn look="ghost" disabled={machines.loadsLoading} onClick={() => checkMachineLoads(true)}>
            {machines.loadsLoading ? 'Checking…' : 'Check now'}
          </Btn>
          <Btn onClick={() => setAdding(true)}>Add a machine</Btn>
        </span>
      </div>
      <Group label="Machines">
        {machines.machines.map((machine) => {
          const load = machines.loads?.find((one) => one.id === machine.id)
          const { tone, text } = stateOf(load)
          return (
            <Row
              key={machine.id}
              id={machine.id}
              tone={tone}
              title={machine.name}
              pill={
                <>
                  <Pill tone={tone}>{text}</Pill> {machine.id === best && <Pill>least busy</Pill>}
                </>
              }
              detail={
                <>
                  ssh {machine.host} · {machine.account === 'team' ? 'team account' : 'your account'}
                  {machine.builtIn ? ' · the default' : ''}
                  {settingsText(machine) && ` · ${settingsText(machine)}`}
                  {load?.reachable && <div>{loadSummary(load)}</div>}
                  {load?.problems.map((problem) => <div key={problem}>{problem}</div>)}
                </>
              }
              actions={
                !machine.builtIn && (
                  <>
                    <Btn look="ghost" onClick={() => setEditing(machine)} aria-label={`Order and CPU limit of ${machine.name}`}>
                      Edit
                    </Btn>
                    <Btn look="ghost" onClick={() => remove(machine)} aria-label={`Remove ${machine.name}`}>
                      Remove
                    </Btn>
                  </>
                )
              }
            />
          )
        })}
      </Group>
      <Label>Investigations</Label>
      <Group>
        <Row
          title="Where alerts are investigated"
          detail="Investigations already started stay on their machine"
          actions={
            <select aria-label="Machine for investigations" value={machines.investigations ?? ''} onChange={(event) => void saveOr(machines.chooseInvestigations(event.target.value || null))}>
              <option value="">The team-account machine</option>
              {machines.machines.map((machine) => (
                <option key={machine.id} value={machine.id}>
                  {machine.name}
                </option>
              ))}
            </select>
          }
        />
      </Group>
      {adding && <AddMachine add={machines.add} onClose={() => setAdding(false)} />}
      {editing && <EditMachine machine={editing} save={machines.setSettings} onClose={() => setEditing(null)} />}
    </>
  )
}
