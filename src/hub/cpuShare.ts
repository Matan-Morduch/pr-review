import { type AppSession, type ClaudeProcess, type KnownSession, matchSessions } from '../factory/activity/machineSessions.ts'
import type { Places } from '../factory/projectOf.ts'
import { placeInLine, type Priorities, type Priority } from './priority.ts'

// The live app has a service of its own beside the groups; its weight is 10000, so it stays above every project.
export const CPU_WEIGHTS: Record<Priority, number> = { high: 1000, normal: 100, low: 10 }

// What tells the processes of a project on a machine. `ids` are Claude sessions, `tickets` names the project of a sub-ticket.
export interface Claims {
  ids: Record<string, string>
  folders: { folder: string; project: string }[]
  tickets: Record<string, string>
}

type ProjectOf = (session: Pick<AppSession, 'ticket' | 'href'>) => string | null

const WORK_HREF = /^\?work=(w-[a-z0-9]+)$/

// The project that counts for the CPU, or the sub-ticket with a priority of its own. Work without a ticket belongs to the project you put it under.
export const projectFinder =
  (places: Pick<Places, 'of'>, work: readonly { id: string; project?: string | null }[], priorities: Priorities): ProjectOf => {
    const under = new Map(work.map((item) => [item.id, item.project ?? null]))
    return ({ ticket, href }) => {
      return placeInLine(places, priorities, { ticket, project: under.get(WORK_HREF.exec(href)?.[1] ?? '') }).holder
    }
  }

export const claimsOf = (known: readonly KnownSession[], machine: string, projectOf: ProjectOf, tickets: readonly string[]): Claims => {
  const ids = new Map<string, string>()
  const folders: Claims['folders'] = []
  const seen = new Set<string>()
  for (const record of known) {
    const project = projectOf(record)
    // The first record that names a session says whose it is, as on the machines page.
    for (const id of record.ids) if (!seen.has(id)) {
      seen.add(id)
      if (project) ids.set(id, project)
    }
    if (project && (record.machine === null || record.machine === machine)) folders.push(...record.folders.map((folder) => ({ folder, project })))
  }
  return { ids: Object.fromEntries(ids), folders, tickets: Object.fromEntries(tickets.flatMap((ticket) => {
    const project = projectOf({ ticket, href: '' })
    return project && project !== ticket.toUpperCase() ? [[ticket.toUpperCase(), project]] : []
  })) }
}

/* ---------- which machine needs a look ---------- */

export interface MachineShares {
  // Something there is not at its usual share, or may be: an answer can get lost on the way.
  holds: boolean
  can: boolean
  why?: string
  mac?: boolean
}

export const unevenLevels = (priorities: Priorities): Record<string, Exclude<Priority, 'normal'>> => Object.fromEntries(Object.entries(priorities).flatMap(([ticket, level]) => (level === 'high' || level === 'low' ? [[ticket.toUpperCase(), level]] : [])))

export const needsLook = (priorities: Priorities, known: MachineShares | undefined): boolean => {
  if (known?.holds) return true
  const levels = Object.values(unevenLevels(priorities))
  // On a Mac there is nothing to do for a high project.
  return known?.mac ? levels.includes('low') : levels.length > 0
}

/* ---------- who uses the CPU now ---------- */

// Shares of the whole machine, 0 to 1, measured over the same moment.
export interface CpuUse {
  mac: boolean
  claude: { pid: number; use: number }[]
  // Outside every Claude session, by the folder they run in.
  others: { cwd: string; use: number }[]
  // A group counts all it used, also what processes used that are gone already.
  groups: { ticket: string; use: number }[]
}

export interface ProjectCpu {
  ticket: string
  use: number
}

export interface MachineCpu {
  mac: boolean
  projects: ProjectCpu[]
  other: number
  free: number
}

const NOTHING = { sessionId: null, branch: null, state: 'unknown', upSeconds: null, lastAt: null, cpu: null } as const

export const cpuByProject = (load: { cpuUsed?: number; claude?: ClaudeProcess[]; cpuUse?: CpuUse }, known: readonly KnownSession[], machine: string, repos: readonly string[], projectOf: ProjectOf): MachineCpu | null => {
  const { cpuUse, cpuUsed } = load
  if (!cpuUse || cpuUsed === undefined) return null
  const useOf = new Map(cpuUse.claude.map((one) => [one.pid, one.use]))
  const strays: ClaudeProcess[] = cpuUse.others.map(({ cwd }, at) => ({ ...NOTHING, pid: -1 - at, cwd }))
  cpuUse.others.forEach(({ use }, at) => useOf.set(-1 - at, use))
  const found = new Map<string, number>()
  for (const row of matchSessions([...(load.claude ?? []), ...strays], known, machine, repos)) {
    const project = row.app && projectOf(row.app)
    if (project) found.set(project, (found.get(project) ?? 0) + (useOf.get(row.pid) ?? 0))
  }
  // A group can be left from when a sub-ticket still had a priority of its own.
  const grouped = new Map<string, number>()
  for (const { ticket, use } of cpuUse.groups) {
    const project = projectOf({ ticket, href: '' }) ?? ticket
    grouped.set(project, (grouped.get(project) ?? 0) + use)
  }
  for (const [project, use] of grouped) found.set(project, Math.max(found.get(project) ?? 0, use))
  const projects = [...found].map(([ticket, use]) => ({ ticket, use })).sort((left, right) => right.use - left.use || left.ticket.localeCompare(right.ticket))
  const sum = projects.reduce((total, { use }) => total + use, 0)
  // Two ways of counting never agree to the last bit; the parts of one bar must.
  const used = Math.min(1, Math.max(cpuUsed, sum))
  const fit = sum > 1 ? 1 / sum : 1
  return { mac: cpuUse.mac, projects: projects.map(({ ticket, use }) => ({ ticket, use: use * fit })), other: Math.max(0, used - Math.min(1, sum)), free: 1 - used }
}

export interface CpuPart {
  key: string
  level: Priority | 'other'
  percent: number
}

const percent = (share: number) => Math.round(share * 100)

export const cpuParts = (cpu: MachineCpu, priorities: Priorities): CpuPart[] =>
  [...cpu.projects.map(({ ticket, use }) => ({ key: ticket, level: priorities[ticket] ?? ('normal' as const), percent: percent(use) })), { key: 'other', level: 'other' as const, percent: percent(cpu.other) }].filter((part) => part.percent > 0)

const LEVEL: Record<Priority, string> = { high: ' (high)', normal: '', low: ' (low)' }
export const MAC_NOTE = 'On a Mac the app can slow down low projects, but it cannot put a high one first.'

export const cpuText = (cpu: MachineCpu, priorities: Priorities, nameOf: (ticket: string) => string, shares?: MachineShares): string => {
  const parts = cpuParts(cpu, priorities).map((part) => (part.level === 'other' ? `other ${part.percent}%` : `${nameOf(part.key) || part.key}${LEVEL[part.level]} ${part.percent}%`))
  const free = Math.max(0, 100 - cpuParts(cpu, priorities).reduce((sum, part) => sum + part.percent, 0))
  const line = [...parts, `free ${free}%`].join(', ')
  const uneven = Object.keys(unevenLevels(priorities)).length > 0
  return [
    `CPU now: ${line}.`,
    cpu.projects.length === 0 && 'No Claude session of your projects.',
    cpu.mac && cpu.projects.length > 0 && MAC_NOTE,
    uneven && shares && !shares.can && 'This machine cannot give one project more CPU than another, so all share it equally.',
  ]
    .filter(Boolean)
    .join(' ')
}
