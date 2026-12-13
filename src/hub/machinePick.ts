export interface MachineLoad {
  id: string
  reachable: boolean
  problems: string[]
  cpus: number
  load1: number
  freeMemBytes: number
  totalMemBytes: number
  freeDiskBytes: number | null
  sessions: number
  cpuUsed?: number
  herdr?: boolean
  checkedAt: string
  downSince?: string
}

const GB = 1024 ** 3
const MIN_FREE_MEM = 4 * GB
const MIN_FREE_DISK = 20 * GB

export const isReady = (load: MachineLoad) => load.reachable && load.problems.length === 0

export const cpuBusy = (load: MachineLoad) => load.cpuUsed ?? (load.cpus > 0 ? Math.min(1, load.load1 / load.cpus) : 1)

const hasRoom = (load: MachineLoad) => load.freeMemBytes >= MIN_FREE_MEM && (load.freeDiskBytes === null || load.freeDiskBytes >= MIN_FREE_DISK)

const score = (load: MachineLoad) => (load.freeMemBytes / GB) * (1 - cpuBusy(load))

export const recommendMachine = (loads: MachineLoad[]): string | null => {
  const fit = loads.filter((load) => isReady(load) && hasRoom(load))
  if (fit.length === 0) return null
  return fit.reduce((best, load) => (score(load) > score(best) ? load : best)).id
}

const gb = (bytes: number) => `${Math.round(bytes / GB)} GB`

export const loadSummary = (load: MachineLoad): string => {
  if (!load.reachable) return load.problems[0] ?? 'does not answer'
  const parts = [`${gb(load.freeMemBytes)} memory free`, load.freeDiskBytes === null ? null : `${gb(load.freeDiskBytes)} disk free`, `CPU ${Math.round(cpuBusy(load) * 100)}%`, `${load.sessions} Claude running`]
  return parts.filter(Boolean).join(' · ')
}
