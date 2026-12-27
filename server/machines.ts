import { readFile, stat } from 'node:fs/promises'
import { homedir, hostname } from 'node:os'
import { rebootNotice, stuckRebootText } from '../src/lib/machineHealth.ts'
import { sshGateState } from './sshGate.ts'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { addSkillsOn } from './bugSkills.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { bump } from './topics.ts'
import { hostLabel, knownStatus, MACHINE_NAME, readLoad, recentStatus, SSH_HOST, SSH_TARGET, useRepoFolders, vmStatus, type VmStatus } from './vm.ts'
import { type MachineLoad, recommendMachine, roomFor } from '../src/hub/machinePick.ts'
import { canHostSessions } from '../src/work/sessions.ts'
import { LOCAL_HOST } from '../src/lib/sshCommand.ts'
import { freeMachineId, machineCalled } from '../src/hub/machineNames.ts'
import { machineFrom, type MachineSettings, repoFolderFrom, SettingsError, settingsFrom, type StoredMachine, withSettings } from '../src/hub/machineSettings.ts'
import type { PrRef } from '../src/lib/prRef.ts'
import { type BuiltOn, builtOn, ownersFrom, prMachineOf, type SessionOwner } from '../src/work/builtOn.ts'

const FILE = path.join(DATA_DIR, 'machines.json')
const LOAD_FRESH_MS = 30_000
const NAME_SHAPE = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/
const TICKET_ID = /^[A-Z][A-Z0-9]*-\d+$/
export const DEFAULT_MACHINE = 'dev-vm'

export type Machine = StoredMachine

interface Stored {
  machines: Machine[]
  projects: Record<string, string>
  prs: Record<string, string>
  investigations?: string
  // The default machine is not saved with the others; these are the settings it can have.
  builtInVpn?: string
  builtInRepoFolder?: string
}

const builtIn = (stored: Pick<Stored, 'builtInVpn' | 'builtInRepoFolder'> = {}): Machine => ({
  id: DEFAULT_MACHINE,
  name: MACHINE_NAME,
  host: SSH_HOST,
  ...(stored.builtInVpn ? { vpnCheck: stored.builtInVpn } : {}),
  ...(stored.builtInRepoFolder ? { repoFolder: stored.builtInRepoFolder } : {}),
})

const machinesIn = (raw: unknown): Machine[] => (Array.isArray(raw) ? raw.flatMap((value) => machineFrom(value) ?? []).filter((machine) => SSH_TARGET.test(machine.host)) : [])

const idMap = (value: unknown): Record<string, string> =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {}

const shaped = (raw: unknown): Stored => {
  const stored = (raw ?? {}) as Partial<Stored>
  const added = machinesIn(stored.machines).filter((machine) => machine.id !== DEFAULT_MACHINE)
  const builtInVpn = machineFrom({ id: DEFAULT_MACHINE, name: MACHINE_NAME, host: SSH_HOST, vpnCheck: stored.builtInVpn })?.vpnCheck
  const builtInRepoFolder = repoFolderFrom(stored.builtInRepoFolder)
  const ofBuiltIn = { ...(builtInVpn ? { builtInVpn } : {}), ...(builtInRepoFolder ? { builtInRepoFolder } : {}) }
  const machines = [builtIn(ofBuiltIn), ...added]
  const investigations = machines.some((machine) => machine.id === stored.investigations) ? stored.investigations : undefined
  return { machines, projects: idMap(stored.projects), prs: idMap(stored.prs), ...(investigations ? { investigations } : {}), ...ofBuiltIn }
}

const read = async (): Promise<Stored> => shaped(await readJson(FILE))

const readNow = (): Stored => {
  try {
    return shaped(JSON.parse(readFileSync(FILE, 'utf8')))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return shaped(null)
    // Guessing the usual machine here would start work on the wrong one.
    throw new HttpError(500, 'data/machines.json could not be read, so the app does not know where this belongs')
  }
}

useRepoFolders((host) => readNow().machines.find((machine) => machine.host === host && machine.repoFolder)?.repoFolder ?? null)

let writing: Promise<unknown> = Promise.resolve()
const change = (work: (stored: Stored) => Stored): Promise<Stored> => {
  const next = writing.then(async () => {
    const stored = work(await read())
    await writeJson(FILE, { ...stored, machines: stored.machines.filter((machine) => machine.id !== DEFAULT_MACHINE) })
    return stored
  })
  writing = next.catch(() => undefined)
  return next
}

const prKey = (ref: PrRef) => `${ref.owner}/${ref.repo}#${ref.number}`.toLowerCase()

const WORK_DIR = path.join(DATA_DIR, 'work')
const WORK_REPO = (process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono').toLowerCase()
let owners: { stamp: number; list: SessionOwner[] } | null = null

// Every save renames a file into the folder, so its time says when a work changed.
const ownersNow = (): SessionOwner[] => {
  let stamp: number
  try {
    stamp = statSync(WORK_DIR).mtimeMs
  } catch {
    return []
  }
  if (owners?.stamp === stamp) return owners.list
  const list = readdirSync(WORK_DIR)
    .filter((name) => name.endsWith('.json'))
    .flatMap((name) => {
      try {
        return ownersFrom(JSON.parse(readFileSync(path.join(WORK_DIR, name), 'utf8'))) ?? []
      } catch {
        return []
      }
    })
  owners = { stamp, list }
  return list
}

export const builtOnOf = (ref: PrRef): BuiltOn | null => (`${ref.owner}/${ref.repo}`.toLowerCase() === WORK_REPO ? builtOn(ownersNow(), { number: ref.number }) : null)

const reviewFileOf = (ref: PrRef) => path.join(DATA_DIR, `${ref.owner}__${ref.repo}__${ref.number}.review.json`)

const sessionNow = (ref: PrRef): { worktree: string } | null => {
  try {
    const target = (JSON.parse(readFileSync(reviewFileOf(ref), 'utf8')) as { target?: { worktree?: unknown; cwd?: unknown } | null } | null)?.target
    if (!target) return null
    return { worktree: typeof target.worktree === 'string' && target.worktree ? target.worktree : typeof target.cwd === 'string' ? target.cwd : '' }
  } catch {
    return null
  }
}

const knownBuilt = (stored: Pick<Stored, 'machines'>, ref: PrRef): BuiltOn | null => {
  const built = builtOnOf(ref)
  return built && stored.machines.some((machine) => machine.id === built.machine) ? built : null
}

const prMachineIn = (stored: Pick<Stored, 'machines' | 'prs'>, ref: PrRef): string | null => prMachineOf(stored.prs[prKey(ref)] ?? null, knownBuilt(stored, ref), sessionNow(ref))

export const hostOfPr = (ref: PrRef): string => {
  const stored = readNow()
  const id = prMachineIn(stored, ref)
  return stored.machines.find((machine) => machine.id === id)?.host ?? SSH_HOST
}

export const machineIn = (stored: Stored, ticket: string): Machine => stored.machines.find((machine) => machine.id === stored.projects[ticket]) ?? builtIn()
export const machineOfProject = async (ticket: string): Promise<Machine> => machineIn(await read(), ticket)

const view = (stored: Stored, ref: PrRef | null) => ({
  machines: stored.machines.map((machine) => ({ ...machine, builtIn: machine.id === DEFAULT_MACHINE })),
  defaultMachine: DEFAULT_MACHINE,
  projects: stored.projects,
  prMachine: ref ? prMachineIn(stored, ref) : null,
  prBuiltOn: ref ? builtOnOf(ref) : null,
  investigations: stored.investigations ?? null,
})

export const investigationMachine = async (): Promise<Machine | null> => {
  const stored = await read()
  return stored.machines.find((machine) => machine.id === stored.investigations) ?? null
}

export const setInvestigationMachine = async (body: Record<string, unknown>) => {
  const stored = await change((before) => {
    if (body.machine === null) {
      const { investigations: _cleared, ...rest } = before
      return rest
    }
    return { ...before, investigations: requireMachine(before, body.machine) }
  })
  return view(stored, null)
}

export const teamMachine = async (): Promise<Machine | null> => (await read()).machines.find((machine) => machine.account === 'team') ?? null

export const machineById = async (id: string): Promise<Machine | null> => (await read()).machines.find((machine) => machine.id === id) ?? null

export const allMachines = async (): Promise<Machine[]> => (await read()).machines

export const listMachines = async (ref: PrRef | null) => view(await read(), ref)

export const addMachine = async (body: Record<string, unknown>) => {
  const name = String(body.name ?? '').trim()
  const host = String(body.host ?? '').trim()
  if (!NAME_SHAPE.test(name)) throw new HttpError(400, 'Give the machine a short name: letters, digits, spaces, dots, dashes')
  if (!SSH_TARGET.test(host)) throw new HttpError(400, 'The ssh host must look like my-server or user@my-server')
  if (host === LOCAL_HOST) throw new HttpError(400, `"${LOCAL_HOST}" means the machine the app runs on. Type what you write after "ssh" to reach the other machine`)
  const settings = settingsOf(body)
  const stored = await change((before) => {
    const id = freeMachineId(name, before.machines)
    if (id === '' || before.machines.some((machine) => machine.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, `A machine named ${name} already exists`)
    return { ...before, machines: [...before.machines, { id, name, host, ...(body.account === 'team' ? { account: 'team' as const } : {}), ...settings }] }
  })
  return view(stored, null)
}

const settingsOf = (body: Record<string, unknown>): MachineSettings => {
  try {
    return settingsFrom(body)
  } catch (error) {
    throw error instanceof SettingsError ? new HttpError(400, error.message) : error
  }
}

export const setMachineSettings = async (body: Record<string, unknown>) => {
  const settings = settingsOf(body)
  const stored = await change((before) => {
    const id = requireMachine(before, body.id)
    if (id === DEFAULT_MACHINE) {
      if (settings.useLast || settings.cpuLimit !== undefined) throw new HttpError(400, 'The default machine keeps the usual order and no limit')
      const { builtInVpn: _before, ...rest } = before
      return { ...rest, ...(settings.vpnCheck ? { builtInVpn: settings.vpnCheck } : {}) }
    }
    return { ...before, machines: before.machines.map((machine) => (machine.id === id ? { id: machine.id, name: machine.name, host: machine.host, ...(machine.account ? { account: machine.account } : {}), ...(machine.repoFolder ? { repoFolder: machine.repoFolder } : {}), ...settings } : machine)) }
  })
  return view(stored, null)
}

export const setRepoFolder = async (body: Record<string, unknown>) => {
  const cleared = body.folder === null || body.folder === ''
  const folder = cleared ? null : repoFolderFrom(body.folder)
  if (!cleared && !folder) throw new HttpError(400, 'Type the whole path of the folder, like ~/Projects/mono. Letters, digits, dots, dashes and _ only')
  const stored = await change((before) => {
    const machine = machineCalled(String(body.name ?? ''), before.machines)
    if (!machine) throw new HttpError(400, 'Unknown machine')
    // What the last look found was in the old folder.
    loads.delete(machine.id)
    if (machine.id === DEFAULT_MACHINE) {
      const { builtInRepoFolder: _before, ...rest } = before
      return { ...rest, machines: [builtIn({ ...rest, ...(folder ? { builtInRepoFolder: folder } : {}) }), ...before.machines.filter((one) => one.id !== DEFAULT_MACHINE)], ...(folder ? { builtInRepoFolder: folder } : {}) }
    }
    const { repoFolder: _before, ...rest } = machine
    return { ...before, machines: before.machines.map((one) => (one.id === machine.id ? { ...rest, ...(folder ? { repoFolder: folder } : {}) } : one)) }
  })
  return view(stored, null)
}

export const removeMachine = async (id: string | null) => {
  if (id === DEFAULT_MACHINE) throw new HttpError(400, 'The default machine cannot be removed')
  const stored = await change((before) => {
    const users = [...Object.entries(before.projects), ...Object.entries(before.prs)].filter(([, machine]) => machine === id).map(([name]) => name)
    if (users.length > 0) throw new HttpError(409, `Still used by ${users.slice(0, 5).join(', ')}${users.length > 5 ? ` and ${users.length - 5} more` : ''}`)
    return { ...before, machines: before.machines.filter((machine) => machine.id !== id) }
  })
  return view(stored, null)
}

const nameIn = (stored: Stored, id: string) => stored.machines.find((machine) => machine.id === id)?.name ?? id

const requireMachine = (stored: Stored, id: unknown): string => {
  if (typeof id !== 'string' || !stored.machines.some((machine) => machine.id === id)) throw new HttpError(400, 'Unknown machine')
  return id
}

const hasSession = async (ref: PrRef) => {
  const review = (await readJson(reviewFileOf(ref))) as { target?: unknown } | null
  return Boolean(review?.target)
}

export const setPrMachine = async (ref: PrRef, body: Record<string, unknown>) => {
  const pinned = await hasSession(ref)
  const built = builtOnOf(ref)
  const stored = await change((before) => {
    const id = requireMachine(before, body.machine)
    const current = prMachineIn(before, ref) ?? DEFAULT_MACHINE
    if (pinned && current !== id) throw new HttpError(409, 'Claude already works on this PR on another machine')
    if (!pinned && built && before.machines.some((machine) => machine.id === built.machine) && built.machine !== id) throw new HttpError(409, `Claude built this PR on ${nameIn(before, built.machine)} (${built.session}), so it works there`)
    return { ...before, prs: { ...before.prs, [prKey(ref)]: id } }
  })
  return view(stored, ref)
}

// Before a PR gets its Claude session: its checkout was looked up on the machine it has now, so that machine stays its own.
export const pinPrMachine = async (ref: PrRef): Promise<string> => {
  const stored = await change((before) => ({ ...before, prs: { ...before.prs, [prKey(ref)]: prMachineOf(before.prs[prKey(ref)] ?? null, knownBuilt(before, ref), null) ?? DEFAULT_MACHINE } }))
  return stored.prs[prKey(ref)]
}

export const setProjectMachine = async (body: Record<string, unknown>) => {
  const ticket = String(body.ticket ?? '').trim().toUpperCase()
  if (!TICKET_ID.test(ticket)) throw new HttpError(400, 'Enter a ticket id like ANCR-1234')
  const stored = await change((before) => {
    const id = requireMachine(before, body.machine)
    if (before.projects[ticket] && before.projects[ticket] !== id) throw new HttpError(409, `${ticket} already works on ${nameIn(before, before.projects[ticket])}`)
    return { ...before, projects: { ...before.projects, [ticket]: id } }
  })
  return view(stored, null)
}

const plainReason = (error: unknown, host: string) => {
  const firstLine = (error instanceof Error ? error.message : String(error)).split('\n')[0]
  const withoutHost = firstLine.split(': ').filter((part) => part !== hostLabel(host) && part !== host.split('@').pop())
  return withoutHost.join(': ').slice(0, 200) || 'does not answer'
}

const loads = new Map<string, MachineLoad>()
const loading = new Map<string, Promise<MachineLoad>>()

// A look that began before the skills were added does not know them yet.
const skillsAdded = new Map<string, { at: number; missing: string[] }>()
const skillsAddedAfter = (id: string, since: number): Pick<MachineLoad, 'missingSkills'> => {
  const last = skillsAdded.get(id)
  return last && last.at >= since ? { missingSkills: last.missing } : {}
}

export const addBugSkills = async (body: Record<string, unknown>): Promise<{ added: string[] }> => {
  const stored = await read()
  const id = requireMachine(stored, body.machine)
  const { host } = stored.machines.find((machine) => machine.id === id) ?? builtIn(stored)
  const { added, missing } = await addSkillsOn(host)
  skillsAdded.set(id, { at: Date.now(), missing })
  const known = loads.get(id)
  if (known) loads.set(id, { ...known, missingSkills: missing })
  bump('machines')
  if (missing.length > 0) throw new HttpError(409, `${missing.map((name) => `~/.claude/skills/${name}`).join(' and ')} on ${hostLabel(host)} is there without a SKILL.md, and the app never changes a folder it finds`)
  return { added }
}

const loadOf = (machine: Machine, repo: string, fresh: boolean): Promise<MachineLoad> => measured(machine, repo, fresh).then((load) => withSettings(machine, load))

const measured = (machine: Machine, repo: string, fresh: boolean): Promise<MachineLoad> => {
  const known = loads.get(machine.id)
  if (!fresh && known && Date.now() - Date.parse(known.checkedAt) < LOAD_FRESH_MS) return Promise.resolve(known)
  const running = loading.get(machine.id)
  if (running) return running
  const since = Date.now()
  const check = readLoad(repo, machine.host)
    .then((load): MachineLoad => ({ id: machine.id, reachable: true, ...load, ...skillsAddedAfter(machine.id, since), checkedAt: new Date().toISOString() }))
    .catch(
      (error: unknown): MachineLoad => ({
        id: machine.id,
        // The machine the app runs on always answers; only the look at it can fail.
        reachable: machine.host === LOCAL_HOST,
        problems: [plainReason(error, machine.host)],
        cpus: 0,
        load1: 0,
        freeMemBytes: 0,
        totalMemBytes: 0,
        freeDiskBytes: null,
        sessions: 0,
        herdr: false,
        checkedAt: new Date().toISOString(),
        downSince: known?.downSince ?? new Date().toISOString(),
      }),
    )
    .then((load) => {
      loads.set(machine.id, load)
      loading.delete(machine.id)
      // The pages that only know the status must hear it too.
      const status = knownStatus(machine.host, Infinity, () => undefined)
      if (status && (status.state === 'ok') !== load.reachable) void vmStatus(true, machine.host).then(() => bump('machines'))
      return load
    })
  loading.set(machine.id, check)
  return check
}

export const knownLoads = (): MachineLoad[] => [...loads.values()]

export const machineLoads = async (repo: string, fresh: boolean) => {
  const stored = await read()
  return { loads: await Promise.all(stored.machines.map((machine) => loadOf(machine, repo, fresh))) }
}

// For a page: what each machine said last, at once. A machine nobody asked yet is missing; `machines` is told when its answer is there.
export const shownLoads = async (repo: string): Promise<MachineLoad[]> =>
  (await read()).machines.flatMap((machine) => {
    const known = loads.get(machine.id)
    if (!known || Date.now() - Date.parse(known.checkedAt) > LOAD_FRESH_MS) void loadOf(machine, repo, false).then(() => bump('machines'))
    return known ? [withSettings(machine, known)] : []
  })

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'

// How many more build sessions all machines together have room for.
export const machineRoom = async (): Promise<number> => (await machineLoads(REPO, true)).loads.filter(canHostSessions).reduce((sum, load) => sum + roomFor(load), 0)

const KNOWN_FOR_MS = 60_000
export const isDown = async (machine: Machine): Promise<boolean> => (await recentStatus(machine.host, KNOWN_FOR_MS)).state !== 'ok'

export const knownDown = async (): Promise<{ id: string; name: string }[]> =>
  (await read()).machines.filter((machine) => (knownStatus(machine.host, KNOWN_FOR_MS, () => bump('machines'))?.state ?? 'ok') !== 'ok').map(({ id, name }) => ({ id, name }))

// New work does not start on a machine that does not answer: the least busy one that does takes it.
export const usableMachine = async (wanted: Machine): Promise<{ machine: Machine; instead: boolean }> => {
  if ((await vmStatus(false, wanted.host)).state === 'ok') return { machine: wanted, instead: false }
  const { machines } = await read()
  const others = machines.filter((machine) => machine.id !== wanted.id)
  const loads = await Promise.all(others.map((machine) => loadOf(machine, REPO, false)))
  const best = recommendMachine(loads) ?? loads.find((load) => load.reachable)?.id
  const machine = others.find((candidate) => candidate.id === best)
  return machine ? { machine, instead: true } : { machine: wanted, instead: false }
}

export const machineIdOfPr = (stored: Pick<Stored, 'machines' | 'prs'>, ref: PrRef): string => prMachineIn(stored, ref) ?? DEFAULT_MACHINE
export const placements = (): Promise<Stored> => read()

// Only for a move off a machine that is down: what was there is restored first, so the old place no longer counts.
export const placeOn = (to: string, moved: { prs?: readonly PrRef[]; ticket?: string }): Promise<Stored> =>
  change((before) => {
    const id = requireMachine(before, to)
    return { ...before, prs: { ...before.prs, ...Object.fromEntries((moved.prs ?? []).map((ref) => [prKey(ref), id])) }, projects: moved.ticket ? { ...before.projects, [moved.ticket]: id } : before.projects }
  })

export interface MachineStatus extends VmStatus {
  id: string
  name: string
}

const REBOOT_REQUIRED = '/var/run/reboot-required'

// The owner of a machine behind Google's tunnel may have a login script of their own; it is what the notice names when it is there.
const loginCommand = () => (existsSync(path.join(homedir(), '.local', 'bin', 'vm-login')) ? '~/.local/bin/vm-login' : 'gcloud auth login')

const updatesNotice = async (): Promise<string | null> => {
  const required = await stat(REBOOT_REQUIRED).then(() => true, () => false)
  const packages = required ? (await readFile(`${REBOOT_REQUIRED}.pkgs`, 'utf8').catch(() => '')).split('\n').map((line) => line.trim()).filter(Boolean) : []
  return rebootNotice(SSH_HOST === LOCAL_HOST ? MACHINE_NAME : hostname(), process.env.PR_REVIEW_INSTALLED !== '1', required, [...new Set(packages)])
}

export const machineStatuses = async (fresh: boolean): Promise<{ statuses: MachineStatus[]; notices: string[]; loginCommand: string }> => {
  const stored = await read()
  const used = new Set([DEFAULT_MACHINE, ...Object.values(stored.projects), ...Object.values(stored.prs)])
  const watched = stored.machines.filter((machine) => used.has(machine.id))
  const notice = await updatesNotice()
  return {
    notices: notice ? [notice] : [],
    loginCommand: loginCommand(),
    statuses: await Promise.all(
      watched.map(async (machine) => {
        const status = await vmStatus(fresh, machine.host)
        const gate = sshGateState(machine.host)
        const paused = gate.open && gate.retryAt !== null ? ` The app paused ssh to ${machine.name} after ${gate.failures} failed logins; it tries again at ${new Date(gate.retryAt).toISOString().slice(11, 16)} UTC.` : ''
        const detail = status.state === 'rebooting' ? stuckRebootText(machine.name, new Date(status.since ?? status.checkedAt)) : status.detail
        return { id: machine.id, name: machine.name, ...status, detail: `${detail}${paused}` }
      }),
    ),
  }
}
