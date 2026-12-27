import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { addBugSkills, addMachine, fetchMachineLoads, fetchMachines, type MachineInfo, type MachinesView, removeMachine, saveInvestigationMachine, saveMachineSettings, savePrMachine, saveProjectMachine, saveRepoFolder } from '../api'
import type { MachineLoad } from '../hub/machinePick'
import type { MachineSettings } from '../hub/machineSettings'

interface Store {
  machines: MachineInfo[]
  defaultMachine: string
  projects: Record<string, string>
  prMachines: Record<string, string | null>
  prBuilt: Record<string, MachinesView['prBuiltOn']>
  investigations: string | null
  loaded: boolean
  loads: MachineLoad[] | null
  loadsLoading: boolean
  // Why the bug skills could not be added, per machine.
  skillProblems: Record<string, string>
}

let store: Store = { machines: [], defaultMachine: 'dev-vm', projects: {}, prMachines: {}, prBuilt: {}, investigations: null, loaded: false, loads: null, loadsLoading: false, skillProblems: {} }
const listeners = new Set<() => void>()

const publish = (change: Partial<Store>) => {
  store = { ...store, ...change }
  listeners.forEach((listener) => listener())
}

const take = (view: MachinesView, ref: string | null) =>
  publish({
    machines: view.machines,
    defaultMachine: view.defaultMachine,
    projects: view.projects,
    investigations: view.investigations ?? null,
    loaded: true,
    prMachines: ref ? { ...store.prMachines, [ref]: view.prMachine } : store.prMachines,
    prBuilt: ref ? { ...store.prBuilt, [ref]: view.prBuiltOn ?? null } : store.prBuilt,
  })

const RETRY_MS = 3000
const asked = new Set<string>()

const load = (ref: string | null) => {
  const key = ref ?? ''
  if (asked.has(key)) return
  asked.add(key)
  fetchMachines(ref)
    .then((view) => take(view, ref))
    .catch(() => {
      asked.delete(key)
      window.setTimeout(() => load(ref), RETRY_MS)
    })
}

let loadsRunning = false

export const checkMachineLoads = (fresh: boolean) => {
  if (loadsRunning) return
  loadsRunning = true
  publish({ loadsLoading: true })
  fetchMachineLoads(fresh)
    .then(({ loads }) => publish({ loads }))
    .catch(() => undefined)
    .finally(() => {
      loadsRunning = false
      publish({ loadsLoading: false })
    })
}

export const putBugSkills = async (id: string): Promise<void> => {
  const { [id]: _before, ...others } = store.skillProblems
  try {
    await addBugSkills(id)
    publish({ skillProblems: others, loads: store.loads?.map((load) => (load.id === id ? { ...load, missingSkills: [] } : load)) ?? null })
  } catch (failure) {
    publish({ skillProblems: { ...others, [id]: failure instanceof Error ? failure.message : String(failure) } })
  }
}

export const useMachines = (ref: string | null = null) => {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => store,
  )
  useEffect(() => load(ref), [ref])
  const choosePr = useCallback((machine: string) => (ref ? savePrMachine(ref, machine).then((view) => take(view, ref)) : Promise.resolve()), [ref])
  return {
    ...current,
    prKnown: ref !== null && ref in current.prMachines,
    prMachine: ref ? (current.prMachines[ref] ?? null) : null,
    prBuiltOn: ref ? (current.prBuilt[ref] ?? null) : null,
    nameOf: (id: string | null) => current.machines.find((machine) => machine.id === (id ?? current.defaultMachine))?.name ?? (current.loaded ? (id ?? current.defaultMachine) : 'its machine'),
    choosePr,
    chooseProject: (ticket: string, machine: string) => saveProjectMachine(ticket, machine).then((view) => take(view, null)),
    add: (name: string, host: string, team = false, settings: MachineSettings = {}) => addMachine(name, host, team, settings).then((view) => {
        take(view, null)
        return view.machines.find((machine) => machine.name === name)?.id ?? null
      }),
    setSettings: (id: string, settings: MachineSettings) => saveMachineSettings(id, settings).then((view) => take(view, null)),
    setRepoFolder: (name: string, folder: string | null) => saveRepoFolder(name, folder).then((view) => take(view, null)),
    chooseInvestigations: (machine: string | null) => saveInvestigationMachine(machine).then((view) => take(view, null)),
    remove: (id: string) => removeMachine(id).then((view) => take(view, null)),
  }
}
