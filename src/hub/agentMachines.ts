import { cpuBusy, type MachineLoad } from './machinePick'

interface KnownMachine {
  id: string
  name: string
  host: string
}

const GB = 1024 ** 3

const hostName = (host: string) => host.split('@').pop() ?? host

export const machineOfHost = (host: string | null, machines: readonly KnownMachine[], here: string): string | null => {
  const wanted = host === null ? here : hostName(host)
  return machines.find((machine) => hostName(machine.host) === wanted || (host === null && machine.name === here))?.id ?? null
}

export const groupByMachine = <T extends { machine: string | null }>(agents: readonly T[], machines: readonly { id: string; name: string }[]) => {
  const known = new Set(machines.map((machine) => machine.id))
  const groups = machines.map((machine) => ({ id: machine.id as string | null, name: machine.name, agents: agents.filter((agent) => agent.machine === machine.id) }))
  const elsewhere = agents.filter((agent) => agent.machine === null || !known.has(agent.machine))
  return elsewhere.length > 0 ? [...groups, { id: null, name: 'Other', agents: elsewhere }] : groups
}

export const usageText = (load: MachineLoad | undefined): string => {
  if (!load) return ''
  if (!load.reachable) return `Not answering: ${load.problems[0] ?? 'no reason given'}`
  const used = Math.round((load.totalMemBytes - load.freeMemBytes) / GB)
  const parts = [`CPU ${Math.round(cpuBusy(load) * 100)}% of ${load.cpus} cores`, `memory ${used} of ${Math.round(load.totalMemBytes / GB)} GB used`]
  if (load.freeDiskBytes !== null) parts.push(`${Math.round(load.freeDiskBytes / GB)} GB disk free`)
  return parts.join(' · ')
}
