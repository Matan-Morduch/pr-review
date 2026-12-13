import { useSyncExternalStore } from 'react'
import { fetchMachineStatuses, type MachineStatus } from '../api'

let statuses: MachineStatus[] = []
const listeners = new Set<() => void>()

export const publishMachineStatuses = (next: MachineStatus[]) => {
  statuses = next
  listeners.forEach((listener) => listener())
}

export const recheckMachines = () => fetchMachineStatuses(true).then((answer) => publishMachineStatuses(answer.statuses))

export const useMachineDown = (id: string | null): MachineStatus | null => {
  const all = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => statuses,
  )
  return all.find((status) => status.id === id && status.state !== 'ok') ?? null
}
