import path from 'node:path'
import type { Priorities } from '../src/hub/priority.ts'
import { type Claims, claimsOf, CPU_WEIGHTS, type MachineShares, needsLook, unevenLevels } from '../src/hub/cpuShare.ts'
import { onRunStart } from './claude.ts'
import { CPU_SHARE_SCRIPT } from './cpuGroupsScript.ts'
import { readProjects } from './hub.ts'
import { knownNow } from './machineSessions.ts'
import { allMachines, type Machine } from './machines.ts'
import { readPriorities } from './priorities.ts'
import { onSessionsOpened } from './sessions.ts'
import { DATA_DIR, readJson, writeJson } from './store.ts'
import { appMode, registerTimer } from './timers.ts'
import { knownStatus, runRemoteNode } from './vm.ts'

const FILE = path.join(DATA_DIR, 'cpu-groups.json')
const EVERY_MS = 60_000
const TIMEOUT_MS = 60_000
const STATUS_FOR_MS = 2 * 60_000
// Claude is on its machine a few seconds after the app started it.
const STARTED_MS = 8_000
const CANNOT_AGAIN_MS = 30 * 60_000
const NO_CLAIMS: Claims = { ids: {}, folders: [], tickets: {} }

export interface ShareInput {
  levels: ReturnType<typeof unevenLevels>
  weights: typeof CPU_WEIGHTS
  claims: Claims
}

interface Answer extends MachineShares {
  problems?: string[]
}

export type SharesByMachine = Record<string, MachineShares>

interface World {
  machines: () => Promise<Machine[]>
  priorities: () => Promise<Priorities>
  // Null while the projects are not known: a sub-ticket would look like a project of its own.
  claims: (machine: string) => Promise<Claims | null>
  answers: (machine: Machine) => boolean
  ask: (machine: Machine, input: ShareInput) => Promise<Answer>
  read: () => Promise<SharesByMachine>
  write: (shares: SharesByMachine) => Promise<void>
  now: () => number
}

export const createCpuShares = (world: World) => {
  let writing: Promise<unknown> = Promise.resolve()
  const keep = (id: string, shares: MachineShares): Promise<void> => {
    const next = writing.then(async () => {
      const before = await world.read()
      if (JSON.stringify(before[id]) !== JSON.stringify(shares)) await world.write({ ...before, [id]: shares })
    })
    writing = next.catch(() => undefined)
    return next
  }
  const cannotSince = new Map<string, number>()

  const shareOn = async (machine: Machine): Promise<void> => {
    const [priorities, before] = await Promise.all([world.priorities(), world.read()])
    if (world.now() - (cannotSince.get(machine.id) ?? -Infinity) < CANNOT_AGAIN_MS || !needsLook(priorities, before[machine.id]) || !world.answers(machine)) return
    const levels = unevenLevels(priorities)
    const uneven = Object.keys(levels).length > 0
    const claims = uneven ? await world.claims(machine.id) : NO_CLAIMS
    if (!claims) return
    const { problems, holds, can, why, mac } = await world.ask(machine, { levels, weights: CPU_WEIGHTS, claims }).catch(async (error: unknown) => {
      // The answer got lost, not always the work: something there may have to be undone later.
      if (uneven) await keep(machine.id, { ...(before[machine.id] ?? { can: true }), holds: true })
      throw error
    })
    if (can) cannotSince.delete(machine.id)
    else cannotSince.set(machine.id, world.now())
    await keep(machine.id, { holds, can, ...(why ? { why } : {}), ...(mac ? { mac } : {}) })
    if (problems?.length) console.warn(`[pr-review] CPU groups on ${machine.name}: ${problems.join('; ')}`)
  }

  // One look at a time on a machine; what is asked meanwhile is one more look afterwards.
  const looking = new Map<string, { again: boolean; done: Promise<void> }>()
  const look = (machine: Machine): Promise<void> => {
    const running = looking.get(machine.id)
    if (running) {
      running.again = true
      return running.done
    }
    const state = { again: false, done: Promise.resolve() }
    looking.set(machine.id, state)
    state.done = (async () => {
      try {
        do {
          state.again = false
          await shareOn(machine)
        } while (state.again)
      } finally {
        looking.delete(machine.id)
      }
    })()
    return state.done
  }

  return async (wanted: (machine: Machine) => boolean = () => true): Promise<void> => {
    const machines = (await world.machines()).filter(wanted)
    await Promise.all(machines.map((machine) => look(machine).catch((error: unknown) => console.error(`[pr-review] the CPU of ${machine.name} could not be shared by priority`, error))))
  }
}

const readShares = async (): Promise<SharesByMachine> => ((await readJson(FILE)) as { machines?: SharesByMachine } | null)?.machines ?? {}

const share = createCpuShares({
  machines: allMachines,
  // A project you archived counts as normal, so nothing of it stays behind on a machine.
  priorities: async () => {
    const [priorities, { projects }] = await Promise.all([readPriorities(), readProjects()])
    return Object.fromEntries(projects.flatMap(({ ticket }) => (priorities[ticket] ? [[ticket, priorities[ticket]]] : [])))
  },
  claims: async (machine) => {
    const { known, projectOf, places, tickets } = await knownNow()
    return tickets.length === 0 ? null : claimsOf(known, machine, projectOf, tickets, places)
  },
  answers: (machine) => (knownStatus(machine.host, STATUS_FOR_MS, () => undefined)?.state ?? 'ok') === 'ok',
  ask: (machine, input) => runRemoteNode<Answer>(CPU_SHARE_SCRIPT, input, machine.host, TIMEOUT_MS),
  read: readShares,
  write: (machines) => writeJson(FILE, { machines }),
  now: Date.now,
})

// Processes of real projects are touched, so never from a test or the sandbox.
const isLive = () => appMode(process.env) === 'live' && process.env.PR_REVIEW_TIMERS !== 'off'

const inBackground = (wanted?: (machine: Machine) => boolean) => {
  if (isLive()) void share(wanted).catch((error: unknown) => console.error('[pr-review] the CPU could not be shared by priority', error))
}

export const shareCpuNow = () => inBackground()

// For the pages: how each project stands, and what a machine can do about it.
export const loadPriorities = async () => ({ projects: await readPriorities(), machines: await readShares() })

const soon = (wanted: (machine: Machine) => boolean) => void setTimeout(() => inBackground(wanted), STARTED_MS).unref()
onRunStart((host) => soon((machine) => machine.host === host))
onSessionsOpened((ids) => soon((machine) => ids.includes(machine.id)))

registerTimer({ name: 'cpu-share', label: 'CPU by priority of the projects', everyMs: EVERY_MS, safety: 'outward', run: () => share() })
