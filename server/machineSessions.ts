import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { activeRuns, currentRun } from './claude.ts'
import { terminalsNow } from './herdrAgents.ts'
import { shownHub } from './hub.ts'
import { allJobs } from './jobs.ts'
import { allMachines, machineIdOfPr, placements } from './machines.ts'
import { readPriorities } from './priorities.ts'
import { DATA_DIR, readJson } from './store.ts'
import { listWork } from './work.ts'
import { knownSessions, type SessionSources } from '../src/factory/activity/knownSessions.ts'
import { matchSessions, type SessionRow, withSheets } from '../src/factory/activity/machineSessions.ts'
import { placesOf } from '../src/factory/projectOf.ts'
import { cpuByProject, type MachineCpu, projectFinder } from '../src/hub/cpuShare.ts'
import type { MachineLoad } from '../src/hub/machinePick.ts'
import { shortPrTitle } from '../src/lib/prTitle.ts'

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const REVIEW_FILE = /^(.+?)__(.+)__(\d+)\.review\.json$/

interface Target {
  repo: string
  number: number
  sessionId: string | null
  worktree: string | null
}

// A review file is large and changes often; only the session it names is wanted, read again when the file changed.
const targets = new Map<string, { mtimeMs: number; target: Target | null }>()

const targetOf = async (name: string): Promise<Target | null> => {
  const found = REVIEW_FILE.exec(name)
  if (!found) return null
  const file = path.join(DATA_DIR, name)
  const { mtimeMs } = await stat(file)
  const known = targets.get(name)
  if (known?.mtimeMs === mtimeMs) return known.target
  const saved = (JSON.parse(await readFile(file, 'utf8')) as { target?: { sessionId?: unknown; worktree?: unknown; cwd?: unknown } | null } | null)?.target
  const text = (value: unknown) => (typeof value === 'string' && value ? value : null)
  const target = saved ? { repo: `${found[1]}/${found[2]}`, number: Number(found[3]), sessionId: text(saved.sessionId), worktree: text(saved.worktree) ?? text(saved.cwd) } : null
  targets.set(name, { mtimeMs, target })
  return target
}

const prTargets = async (): Promise<Target[]> => {
  const names = await readdir(DATA_DIR).catch(() => [] as string[])
  const found = await Promise.all(names.map((name) => targetOf(name).catch(() => null)))
  return found.filter((target): target is Target => target !== null)
}

// What the app knows of its own sessions, and which project each piece of it belongs to.
export const knownNow = async () => {
  const [found, stored, machines, hub, { items }, jobs, leads, priorities] = await Promise.all([
    prTargets(),
    placements(),
    allMachines(),
    shownHub().catch(() => ({ projects: [] })),
    listWork(true),
    allJobs(),
    readJson(path.join(DATA_DIR, 'orchestrators.json')).then((all) => (all ?? {}) as Record<string, { sessionId?: unknown }>),
    readPriorities(),
  ])
  const prs = new Map(hub.projects.flatMap((project) => project.prs.map((pr) => [`${pr.repo}#${pr.number}`.toLowerCase(), { title: shortPrTitle(pr.title), ticket: project.ticket }] as const)))
  const sources: SessionSources = {
    runs: activeRuns().map((run) => ({ key: run.key, kind: run.kind, sessionId: currentRun(run.key)?.sessionId ?? null })),
    work: items,
    teamMachine: machines.find((machine) => machine.account === 'team')?.id ?? null,
    jobs,
    leads: Object.fromEntries(Object.entries(leads).map(([ticket, lead]) => [ticket, { sessionId: typeof lead?.sessionId === 'string' ? lead.sessionId : null }])),
    prs: found.map((target) => {
      const [owner, repo] = target.repo.split('/')
      const known = prs.get(`${target.repo}#${target.number}`.toLowerCase())
      return { ...target, machine: machineIdOfPr(stored, { owner, repo, number: target.number }), title: known?.title ?? null, ticket: known?.ticket ?? null }
    }),
    workRepo: REPO,
  }
  const places = placesOf(hub.projects)
  return {
    known: knownSessions(sources),
    repos: [...new Set([REPO, ...sources.prs.map((pr) => pr.repo)])],
    projectOf: projectFinder(places, items, priorities),
    tickets: hub.projects.flatMap((project) => project.tickets.map((ticket) => ticket.id)),
  }
}

export interface MachineSessions {
  rows: SessionRow[]
  cpu: MachineCpu | null
}

// Each machine's Claude sessions, with the page of the ones the app knows, and what each project uses of its CPU.
export const sessionsByMachine = async (loads: readonly Pick<MachineLoad, 'id' | 'claude' | 'cpuUse' | 'cpuUsed'>[]): Promise<Map<string, MachineSessions>> => {
  if (!loads.some((load) => (load.claude ?? []).length > 0 || load.cpuUse)) return new Map()
  const { known, repos, projectOf } = await knownNow()
  const terminals = terminalsNow()?.terminals ?? []
  return new Map(loads.map((load) => [load.id, { rows: withSheets(matchSessions(load.claude ?? [], known, load.id, repos), load.id, terminals), cpu: cpuByProject(load, known, load.id, repos, projectOf) }]))
}
