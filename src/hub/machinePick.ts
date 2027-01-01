import type { ClaudeProcess } from '../factory/activity/machineSessions'
import type { SignInKind } from '../lib/signIn'
import type { CpuUse } from './cpuShare'

export interface MachineLoad {
  id: string
  reachable: boolean
  problems: string[]
  // The problems that signing in on the page solves.
  signIns?: SignInKind[]
  // The folder with the code of the usual repository, as the last look found it.
  repoRoot?: string | null
  cpus: number
  load1: number
  freeMemBytes: number
  totalMemBytes: number
  freeDiskBytes: number | null
  sessions: number
  cpuUsed?: number
  herdr?: boolean
  // Each Claude process there; older answers and a machine that does not answer have none.
  claude?: ClaudeProcess[]
  // What the Claude sessions there use of the CPU, measured in the same look.
  cpuUse?: CpuUse
  // Spec Kit's bug skills that are not there. Work runs without them too, so they are no problem of the machine.
  missingSkills?: string[]
  checkedAt: string
  downSince?: string
  // From Settings → Connections: no new work at or above this CPU share.
  ceiling?: number
  last?: boolean
}

const GB = 1024 ** 3
const MIN_FREE_MEM = 4 * GB
const MIN_FREE_DISK = 20 * GB

export const isReady = (load: MachineLoad) => load.reachable && load.problems.length === 0

export const cpuBusy = (load: MachineLoad) => load.cpuUsed ?? (load.cpus > 0 ? Math.min(1, load.load1 / load.cpus) : 1)

// A machine near 100% is no place for new work, even without a limit of its own.
export const DEFAULT_CEILING = 0.9
export const SESSION_MEM = 4 * GB
const SESSION_CORES = 2

export const shortOf = (load: MachineLoad): 'memory' | 'disk' | null => (load.freeMemBytes < MIN_FREE_MEM ? 'memory' : load.freeDiskBytes !== null && load.freeDiskBytes < MIN_FREE_DISK ? 'disk' : null)

export const ceilingOf = (load: Pick<MachineLoad, 'ceiling'>) => load.ceiling ?? DEFAULT_CEILING

export const overCeiling = (load: MachineLoad) => cpuBusy(load) >= ceilingOf(load)

export const fits = (load: MachineLoad) => isReady(load) && shortOf(load) === null && !overCeiling(load)

// The fuller of processor and memory, 0 to 1: what the machine bars show.
export const busyShare = (load: MachineLoad) => Math.max(cpuBusy(load), load.totalMemBytes > 0 ? 1 - load.freeMemBytes / load.totalMemBytes : 0)

const freer = (left: MachineLoad, right: MachineLoad) => busyShare(left) - busyShare(right) || right.freeMemBytes - left.freeMemBytes

export const recommendMachine = (loads: MachineLoad[]): string | null => {
  const fit = loads.filter(fits)
  const first = fit.some((load) => !load.last) ? fit.filter((load) => !load.last) : fit
  return first.length === 0 ? null : [...first].sort(freer)[0].id
}

export const roomFor = (load: MachineLoad): number => {
  if (!fits(load)) return 0
  const byCpu = Math.floor(((ceilingOf(load) - cpuBusy(load)) * load.cpus) / SESSION_CORES)
  const byMemory = Math.floor((load.freeMemBytes - MIN_FREE_MEM) / SESSION_MEM) + 1
  return Math.max(1, Math.min(byCpu, byMemory))
}

const gb = (bytes: number) => `${Math.round(bytes / GB)} GB`

export const loadSummary = (load: MachineLoad): string => {
  if (!load.reachable) return load.problems[0] ?? 'does not answer'
  const parts = [`${gb(load.freeMemBytes)} memory free`, load.freeDiskBytes === null ? null : `${gb(load.freeDiskBytes)} disk free`, `CPU ${Math.round(cpuBusy(load) * 100)}%`, `${load.sessions} Claude running`]
  return parts.filter(Boolean).join(' · ')
}
