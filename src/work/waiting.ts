import type { Priority } from '../hub/priority.ts'
import { machineCalled } from '../hub/machineNames.ts'
import { fits, isReady, type MachineLoad, overCeiling, recommendMachine, roomFor, SESSION_MEM, shortOf } from '../hub/machinePick.ts'
import { canHostSessions, type NamedMachine, placeSession, type SessionRequest } from './sessions.ts'

// A session that was asked for and has no terminal yet. It is saved with its work, so a restart of the app loses none.
export interface WaitingSession {
  request: SessionRequest
  since: string
  // Null until the app looked at the machines for the first time.
  why: WaitReason | null
  // Set before the machine is asked, so nobody asks it a second time.
  opening?: { at: string; machine: string }
  // The machine stopped answering while it opened there: the session may be there already.
  unsure?: string
}

export interface WaitReason {
  kind: 'full' | 'ahead' | 'memory' | 'disk' | 'down' | 'cannot' | 'nowhere' | 'paused'
  machine: string
  // The project that goes first.
  first?: string
  problem?: string
  // A low project's session starts then at the latest.
  until?: string
}

export const MAX_LOW_WAIT_MS = 2 * 60 * 60_000

export interface Waiter {
  item: string
  name: string
  project: string
  level: Priority
  wanted: string
  // The machine of the work it belongs to, for a session that names no machine that can run it.
  lead: string
  since: number
  // The work is closed or its project is archived.
  closed?: boolean
  // Asked for just now, by an answer to you: that starts while Autopilot is paused too.
  fresh?: boolean
  // A part whose session is not written yet: it keeps its place in the line, and nothing opens for it here.
  expected?: boolean
}

export type Decided = { waiter: Waiter; start: { machine: string; moved?: string } } | { waiter: Waiter; wait: WaitReason }

export interface InLine {
  waiters: readonly Waiter[]
  loads: readonly MachineLoad[]
  names: readonly NamedMachine[]
  // Sessions that open right now, which the measured load does not show yet.
  opening: readonly { machine: string; level: Priority; project: string }[]
  now: number
  paused: boolean
}

const RANK: Record<Priority, number> = { high: 0, normal: 1, low: 2 }

export const inOrder = <T extends { level: Priority; since: number }>(waiters: readonly T[]): T[] => [...waiters].sort((left, right) => RANK[left.level] - RANK[right.level] || left.since - right.since)

const canBeHome = (load: MachineLoad) => !isReady(load) || load.herdr === true

// Where a low session waits: the machine it asked for, else the one of its work. A machine that never runs sessions is no place to wait for.
export const homeOf = ({ wanted, lead }: Pick<Waiter, 'wanted' | 'lead'>, loads: readonly MachineLoad[], names: readonly NamedMachine[]): string => {
  const idOf = (word: string) => machineCalled(word, names)?.id ?? word
  const known = [wanted, lead].map(idOf).find((id) => loads.some((load) => load.id === id && canBeHome(load)))
  return known ?? recommendMachine(loads.filter(canHostSessions)) ?? idOf(lead)
}

export const holdOf = (load: MachineLoad | undefined, machine: string): WaitReason | null => {
  if (!load?.reachable) return { kind: 'down', machine }
  if (!isReady(load)) return { kind: 'down', machine, problem: load.problems[0] }
  if (load.herdr !== true) return { kind: 'cannot', machine }
  const short = shortOf(load)
  return short ? { kind: short, machine } : null
}

// Who starts now, and who waits for what: high projects first, then normal, then low, and the oldest first within each.
export const decideWaiting = ({ waiters, loads: measured, names, opening, now, paused }: InLine): Decided[] => {
  const loads = measured.map((load) => ({ ...load }))
  const taken: { machine: string; level: Priority; project: string }[] = []
  const nameOf = (id: string) => names.find((machine) => machine.id === id)?.name ?? id
  const take = (machine: string, { level, project }: Pick<Waiter, 'level' | 'project'>) => {
    taken.push({ machine, level, project })
    const load = loads.find((known) => known.id === machine)
    if (load) Object.assign(load, { sessions: load.sessions + 1, freeMemBytes: Math.max(0, load.freeMemBytes - SESSION_MEM) })
  }
  for (const session of opening) take(session.machine, session)

  // Sessions of one level share a machine as they always did; a place that a higher level took is gone for the levels below it.
  const goesFirst = (machine: string, level: Priority) => {
    const all = taken.filter((place) => place.machine === machine)
    const before = level === 'low' ? all : all.filter((place) => RANK[place.level] < RANK[level])
    const load = measured.find((known) => known.id === machine)
    return before.length === 0 || (load && roomFor(load) > all.length) ? null : before.sort((left, right) => RANK[left.level] - RANK[right.level])[0]
  }
  const held: Waiter[] = []
  const waitingBefore = (level: Priority) => held.find((waiter) => RANK[waiter.level] < RANK[level])?.project

  const placeLow = (waiter: Waiter): Decided => {
    const machine = homeOf(waiter, loads, names)
    const load = loads.find((known) => known.id === machine)
    const hold = holdOf(load, machine)
    if (hold || !load) return { waiter, wait: hold ?? { kind: 'down', machine } }
    const until = waiter.since + MAX_LOW_WAIT_MS
    if (now >= until) return { waiter, start: { machine } }
    const place = goesFirst(machine, 'low')
    const first = waitingBefore('low') ?? (place && place.level !== 'low' ? place.project : undefined)
    const wait = { machine, until: new Date(until).toISOString(), ...(first ? { first } : {}) }
    if (overCeiling(load)) return { waiter, wait: { kind: 'full', ...wait } }
    if (first) return { waiter, wait: { kind: 'ahead', ...wait } }
    return place ? { waiter, wait: { kind: 'full', ...wait } } : { waiter, start: { machine } }
  }
  const place = (waiter: Waiter): Decided => {
    const seen = loads.map((load) => (goesFirst(load.id, waiter.level) ? { ...load, cpuUsed: 1 } : load))
    const found = placeSession(waiter.wanted, seen, names)
    if (found.machine === null) {
      const first = waitingBefore(waiter.level) ?? loads.map((load) => goesFirst(load.id, waiter.level)?.project).find(Boolean)
      return { waiter, wait: { kind: 'nowhere', machine: homeOf(waiter, loads, names), ...(first ? { first } : {}) } }
    }
    const asked = loads.find((load) => load.id === machineCalled(waiter.wanted, names)?.id)
    const before = asked && fits(asked) && found.moved ? goesFirst(asked.id, waiter.level) : null
    return { waiter, start: { machine: found.machine, ...(before ? { moved: `the place on ${nameOf(asked?.id ?? '')} goes to ${before.project} first` } : found.moved ? { moved: found.moved } : {}) } }
  }

  return inOrder(waiters.filter((waiter) => !waiter.closed)).map((waiter) => {
    const decided = waiter.level === 'low' ? placeLow(waiter) : place(waiter)
    if (!('start' in decided)) {
      held.push(waiter)
      return decided
    }
    if (paused && !waiter.fresh) return { waiter, wait: { kind: 'paused', machine: decided.start.machine } }
    take(decided.start.machine, waiter)
    return decided
  })
}

const MINUTE = 60_000
const lasting = (ms: number) => {
  const minutes = Math.ceil(ms / MINUTE)
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60]
  return [hours > 0 ? `${hours} h` : '', rest > 0 ? `${rest} min` : ''].filter(Boolean).join(' ')
}

const reasonText = ({ kind, machine, first, problem }: WaitReason, nameOf: (id: string) => string): string => {
  const on = nameOf(machine)
  if (kind === 'full') return first ? `${on} is full, and ${first} goes first` : `${on} is full`
  if (kind === 'ahead') return `${first} goes first on ${on}`
  if (kind === 'memory') return `${on} has too little memory free`
  if (kind === 'disk') return `${on} has too little disk space free`
  if (kind === 'down') return problem ? `${on} is not ready (${problem})` : `${on} does not answer`
  if (kind === 'cannot') return `${on} cannot run a build`
  if (kind === 'paused') return 'Autopilot is paused'
  return first ? `No machine has room, and ${first} goes first` : 'No machine has room'
}

// The whole sentence for a waiting session: the reason, and when it goes on.
export const waitText = (why: WaitReason, nameOf: (id: string) => string, now: number): string => {
  const on = nameOf(why.machine)
  const reason = reasonText(why, nameOf)
  if (why.kind === 'paused') return `${reason}, so it does not start by itself.`
  if (why.kind === 'down') return `${reason}. Starts by itself when ${on} ${why.problem ? 'is ready' : 'answers'} again.`
  if (why.kind === 'memory' || why.kind === 'disk') return `${reason}. Starts by itself when there is enough again.`
  if (why.kind === 'cannot') return `${reason}. Starts by itself when it can.`
  const left = why.until ? Date.parse(why.until) - now : null
  return `${reason}. Starts by itself ${left !== null && left <= 0 ? 'within a few minutes' : `when there is room${left === null ? '' : `, in ${lasting(left)} at the latest`}`}.`
}

export const waitsUnder = (waiting: readonly WaitingSession[] | undefined, id: string): WaitingSession | undefined => waiting?.find((session) => session.request.name.endsWith(`-${id.toLowerCase()}`))

export const isOpening = (session: WaitingSession): boolean => session.opening !== undefined || session.why === null

// Its machine is down and the work moved: what waited there, or was lost there while it opened, starts on the new one.
export const movedWaiting = (waiting: readonly WaitingSession[], from: string, fromName: string, to: string): WaitingSession[] =>
  waiting.map(({ opening, unsure, ...session }) => {
    const isThere = [from, fromName.toLowerCase()].includes(session.request.machine.toLowerCase()) || (unsure ?? opening?.machine) === from
    return isThere ? { ...session, request: { ...session.request, machine: to } } : { ...session, ...(opening ? { opening } : {}), ...(unsure ? { unsure } : {}) }
  })
