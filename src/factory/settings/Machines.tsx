import { useEffect, useState } from 'react'
import type { MachineInfo } from '../../api'
import { isReady, type MachineLoad, recommendMachine } from '../../hub/machinePick'
import { type MachineSettings, repoFolderFrom, settingsText } from '../../hub/machineSettings'
import { DEFAULT_VPN_ADDRESS, vpnAddressOf } from '../../hub/vpn'
import { checkMachineLoads, putBugSkills, useMachines } from '../../lib/machines'
import { LOCAL_HOST } from '../../lib/sshCommand'
import { Btn, Group, Label, Pill, Row, showToast, type Tone, Trouble } from '../ui/kit'
import { BugSkills } from './BugSkills'
import { MachineItem, useMachineStates } from './MachineItem'
import { Field, FormSheet, saveOr } from './parts'
import { TeamSkills } from './TeamSkills'

const stateOf = (load: MachineLoad | undefined): { tone: Tone; text: string } =>
  !load ? { tone: 'waiting', text: 'checking' } : !load.reachable ? { tone: 'stopped', text: 'no answer' } : isReady(load) ? { tone: 'done', text: 'ready' } : { tone: 'you', text: 'not ready' }

const withoutKey = <K extends keyof MachineSettings>(settings: MachineSettings, key: K): MachineSettings => Object.fromEntries(Object.entries(settings).filter(([name]) => name !== key))

const OrderAndLimit = ({ settings, change }: { settings: MachineSettings; change: (next: MachineSettings) => void }) => (
  <>
    <Field label="When Claude works here" note="New work goes to the least busy machine. Work that already started stays where it is.">
      <select aria-label="When Claude works here" value={settings.useLast ? 'last' : 'normal'} onChange={(event) => change(event.target.value === 'last' ? { ...settings, useLast: true } : withoutKey(settings, 'useLast'))}>
        <option value="normal">Like the other machines</option>
        <option value="last">Only when the others are full or down</option>
      </select>
    </Field>
    <Field label="CPU limit %" note="No new work starts while the CPU is at or above this. Leave empty for the usual 90%.">
      <input aria-label="CPU limit %" type="number" min={10} max={100} step={1} value={settings.cpuLimit ?? ''} placeholder="90" onChange={(event) => change(event.target.value === '' ? withoutKey(settings, 'cpuLimit') : { ...settings, cpuLimit: Number(event.target.value) })} />
    </Field>
  </>
)

const VpnCheck = ({ settings, change }: { settings: MachineSettings; change: (next: MachineSettings) => void }) => (
  <>
    <div className="sf-choices">
      <label>
        <input type="checkbox" checked={settings.vpnCheck !== undefined} onChange={(event) => change(event.target.checked ? { ...settings, vpnCheck: DEFAULT_VPN_ADDRESS } : withoutKey(settings, 'vpnCheck'))} />
        <b>Check VPN</b>
        <span className="sf-muted">Every minute the app checks from this machine an address that only the VPN reaches. While it does not answer, work that needs the database goes to another machine.</span>
      </label>
    </div>
    {settings.vpnCheck !== undefined && (
      <Field label="Address and port to check" note={vpnAddressOf(settings.vpnCheck) ? undefined : 'Address, colon, port, like 10.105.0.50:5432'}>
        <input aria-label="Address and port to check" spellCheck={false} value={settings.vpnCheck} placeholder={DEFAULT_VPN_ADDRESS} onChange={(event) => change({ ...settings, vpnCheck: event.target.value })} />
      </Field>
    )}
  </>
)

const vpnReady = (settings: MachineSettings) => settings.vpnCheck === undefined || vpnAddressOf(settings.vpnCheck) !== null

export const AddMachine = ({ add, onClose }: { add: (name: string, host: string, team: boolean, settings: MachineSettings) => Promise<string | null>; onClose: () => void }) => {
  const [name, setName] = useState('')
  const [host, setHost] = useState('')
  const [team, setTeam] = useState(false)
  const [settings, setSettings] = useState<MachineSettings>({})
  return (
    <FormSheet
      title="Add a machine"
      saveText="Add"
      canSave={name.trim() !== '' && host.trim() !== '' && vpnReady(settings)}
      onSave={async () => {
        const id = await add(name.trim(), host.trim(), team, settings)
        checkMachineLoads(true)
        // Not waited for: a machine that does not answer would keep this sheet open.
        if (id) void putBugSkills(id)
      }}
      onClose={onClose}
    >
      <Field label="Name">
        <input autoFocus spellCheck={false} value={name} placeholder="dev-vm" onChange={(event) => setName(event.target.value)} />
      </Field>
      <Field label="Address for ssh" note={'What you type after "ssh". The machine needs the code of the repository, Claude Code, and gh signed in to GitHub. The app adds the Spec Kit skills for fixing bugs to ~/.claude/skills there, if they are missing.'}>
        <input spellCheck={false} value={host} placeholder="user@host" onChange={(event) => setHost(event.target.value)} />
      </Field>
      <Field label="Claude account">
        <select value={team ? 'team' : 'mine'} onChange={(event) => setTeam(event.target.value === 'team')}>
          <option value="mine">Mine</option>
          <option value="team">The team account: reads team designs, looks into alerts</option>
        </select>
      </Field>
      <OrderAndLimit settings={settings} change={setSettings} />
      <VpnCheck settings={settings} change={setSettings} />
    </FormSheet>
  )
}

const EditMachine = ({ machine, found, save, saveFolder, onClose }: { machine: MachineInfo; found: string | null; save: (id: string, settings: MachineSettings) => Promise<unknown>; saveFolder: (name: string, folder: string | null) => Promise<unknown>; onClose: () => void }) => {
  const [folder, setFolder] = useState(machine.repoFolder ?? '')
  const typed = folder.trim()
  const [settings, setSettings] = useState<MachineSettings>({ ...(machine.useLast ? { useLast: true as const } : {}), ...(machine.cpuLimit === undefined ? {} : { cpuLimit: machine.cpuLimit }), ...(machine.vpnCheck === undefined ? {} : { vpnCheck: machine.vpnCheck }) })
  return (
    <FormSheet
      title={`Settings of ${machine.name}`}
      canSave={vpnReady(settings) && (typed === '' || repoFolderFrom(typed) !== null)}
      onSave={async () => {
        await save(machine.id, settings)
        if (typed !== (machine.repoFolder ?? '')) await saveFolder(machine.name, typed || null)
        checkMachineLoads(false)
      }}
      onClose={onClose}
    >
      <Field label="Folder of the code" note={found ? `Leave empty to let the app look for it. It found ${found}` : 'Leave empty to let the app look for it.'}>
        <input spellCheck={false} value={folder} placeholder={found ?? '~/Projects/mono'} onChange={(event) => setFolder(event.target.value)} />
      </Field>
      {!machine.builtIn && <OrderAndLimit settings={settings} change={setSettings} />}
      <VpnCheck settings={settings} change={setSettings} />
    </FormSheet>
  )
}

export const Machines = () => {
  const machines = useMachines()
  const states = useMachineStates()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<MachineInfo | null>(null)
  useEffect(() => checkMachineLoads(false), [])
  const best = machines.loads ? recommendMachine(machines.loads) : null
  const checkNow = () => {
    checkMachineLoads(true)
    return states.checkAgain()
  }
  const addBack = async (machine: MachineInfo) => {
    await machines.add(machine.name, machine.host, machine.account === 'team', { useLast: machine.useLast, cpuLimit: machine.cpuLimit, vpnCheck: machine.vpnCheck })
    if (machine.repoFolder) await machines.setRepoFolder(machine.name, machine.repoFolder)
  }
  const remove = async (machine: MachineInfo) => {
    if (await saveOr(machines.remove(machine.id))) showToast(`Removed ${machine.name}.`, { label: 'Undo', run: () => saveOr(addBack(machine)) })
  }
  return (
    <>
      <div className="sf-line">
        <Label>Machines</Label>
        <span className="sf-right">
          <Btn look="ghost" disabled={machines.loadsLoading} onClick={checkNow}>
            {machines.loadsLoading ? 'Checking…' : 'Check now'}
          </Btn>
          <Btn onClick={() => setAdding(true)}>Add a machine</Btn>
        </span>
      </div>
      <Group label="Machines">
        {machines.machines.map((machine) => {
          const load = machines.loads?.find((one) => one.id === machine.id)
          const { tone, text } = stateOf(load)
          const state = states.of.get(machine.id)
          const about = (
            <>
              {machine.host === LOCAL_HOST ? 'the app runs here' : `ssh ${machine.host}`} · {machine.account === 'team' ? 'team account' : 'your account'}
              {machine.builtIn ? ' · the default' : ''}
              {load?.repoRoot && ` · code in ${load.repoRoot}`}
              {settingsText(machine) && ` · ${settingsText(machine)}`}
              <BugSkills machine={machine.id} load={load} />
            </>
          )
          const buttons = (
            <>
              <Btn look="ghost" onClick={() => setEditing(machine)} aria-label={`Settings of ${machine.name}`}>
                Edit
              </Btn>
              {!machine.builtIn && (
                <Btn look="ghost" onClick={() => remove(machine)} aria-label={`Remove ${machine.name}`}>
                  Remove
                </Btn>
              )}
            </>
          )
          const pill = machine.id === best && <Pill>least busy</Pill>
          if (state) return <MachineItem key={machine.id} machine={state} runs={states.runs} checkAgain={states.checkAgain} about={about} pill={pill} buttons={buttons} />
          return (
            <Row
              key={machine.id}
              id={`machine:${machine.id}`}
              tone={tone}
              title={machine.name}
              pill={
                <>
                  <Pill tone={tone}>{text}</Pill> {pill}
                </>
              }
              detail={about}
              actions={buttons}
            />
          )
        })}
      </Group>
      <Trouble error={states.error} />
      <p className="sf-muted">When a machine does not answer, its work waits until it is back, and new work goes to the others. You can also move the work: another machine takes what is on GitHub, and what was not pushed is done again.</p>
      <TeamSkills />
      {machines.machines.length > 1 && (
        <>
          <Label>Alerts</Label>
          <Group>
            <Row
              title="Where Claude looks into alerts"
              detail="Work that already started stays on its machine"
              actions={
                <select aria-label="Machine for alerts" value={machines.investigations ?? ''} onChange={(event) => void saveOr(machines.chooseInvestigations(event.target.value || null))}>
                  <option value="">The machine with the team account</option>
                  {machines.machines.map((machine) => (
                    <option key={machine.id} value={machine.id}>
                      {machine.name}
                    </option>
                  ))}
                </select>
              }
            />
          </Group>
        </>
      )}
      {adding && <AddMachine add={machines.add} onClose={() => setAdding(false)} />}
      {editing && <EditMachine machine={editing} found={machines.loads?.find((one) => one.id === editing.id)?.repoRoot ?? null} save={machines.setSettings} saveFolder={machines.setRepoFolder} onClose={() => setEditing(null)} />}
    </>
  )
}
