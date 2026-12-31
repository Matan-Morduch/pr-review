import { ceilingOf, cpuBusy, fits, isReady, overCeiling, recommendMachine, type MachineLoad } from '../hub/machinePick.ts'
import { machineCalled } from '../hub/machineNames.ts'

export interface SessionRequest {
  machine: string
  name: string
  branch: string
  base: string
  prompt: string
}

export interface OpenedSession {
  name: string
  machine: string
  branch: string
  at: string
  error?: string
  moved?: string
}

export interface NamedMachine {
  id: string
  name: string
}

const MARK = /^\s*\[session\]\s*(\{.*\})\s*$/
const AGENT_NAME = /^[a-z][a-z0-9_-]{0,31}$/
const BRANCH = /^(?!-)(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._/-]{1,120}(?<![./])$/
const MAX_PROMPT = 20_000
export const MAX_SESSIONS_PER_RUN = 8

const GB = 1024 ** 3

const asRequest = (raw: unknown): SessionRequest | null => {
  const value = raw as Partial<Record<keyof SessionRequest, unknown>> | null
  if (typeof value !== 'object' || value === null) return null
  const { machine, name, branch, base, prompt } = value
  if (typeof machine !== 'string' || typeof name !== 'string' || typeof branch !== 'string' || typeof prompt !== 'string') return null
  const baseBranch = typeof base === 'string' && base.trim() ? base.trim() : 'master'
  if (!AGENT_NAME.test(name) || !BRANCH.test(branch) || !BRANCH.test(baseBranch) || !prompt.trim() || prompt.length > MAX_PROMPT) return null
  return { machine: machine.trim(), name, branch, base: baseBranch, prompt: prompt.trim() }
}

export const sessionRequests = (texts: readonly string[]): SessionRequest[] => {
  const found = new Map<string, SessionRequest>()
  for (const line of texts.join('\n').split('\n')) {
    const json = line.match(MARK)?.[1]
    if (!json) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(json)
    } catch {
      continue
    }
    const request = asRequest(parsed)
    if (request && !found.has(request.name)) found.set(request.name, request)
  }
  return [...found.values()].slice(0, MAX_SESSIONS_PER_RUN)
}

export const canHostSessions = (load: MachineLoad) => isReady(load) && load.herdr === true

export interface Placement {
  machine: string | null
  moved?: string
}

const percent = (share: number) => `${Math.round(share * 100)}%`

export const placeSession = (wanted: string, loads: readonly MachineLoad[], names: readonly NamedMachine[]): Placement => {
  const hosts = loads.filter(canHostSessions)
  const best = recommendMachine(hosts)
  const asked = loads.find((load) => load.id === (machineCalled(wanted, names)?.id ?? wanted))
  const othersFit = hosts.some((load) => load !== asked && !load.last && fits(load))
  if (asked && hosts.includes(asked) && fits(asked) && !(asked.last && othersFit)) return { machine: asked.id }
  if (best === null) return { machine: null }
  const why = !asked
    ? `${wanted} is not one of the machines`
    : !isReady(asked)
      ? `${wanted} is not ready (${asked.problems[0] ?? 'does not answer'})`
      : asked.herdr !== true
        ? `${wanted} cannot run a build`
        : overCeiling(asked)
          ? `${wanted} is full: ${percent(cpuBusy(asked))} busy, with a limit of ${percent(ceilingOf(asked))}`
          : fits(asked)
            ? `${wanted} is used last and another machine has room`
            : `${wanted} has too little memory or disk free`
  return { machine: best, moved: why }
}

// Problems that would be the same on any machine, so another one is not tried.
const SAME_EVERYWHERE = /already runs there|already exists there|not on GitHub/
export const NO_ROOM_ERROR = 'no machine has room for another Claude right now'

export interface Placed {
  machine: string
  error?: string
  moved?: string
}

export const openPlaced = async (request: SessionRequest, loads: readonly MachineLoad[], names: readonly NamedMachine[], open: (machine: string) => Promise<{ error?: string }>): Promise<Placed> => {
  const nameOf = (id: string) => names.find((machine) => machine.id === id)?.name ?? id
  const place = placeSession(request.machine, loads, names)
  if (place.machine === null) return { machine: request.machine, error: NO_ROOM_ERROR }
  const moved = place.moved ? { moved: place.moved } : {}
  const first = await open(place.machine)
  if (!first.error) return { machine: place.machine, ...moved }
  const next = SAME_EVERYWHERE.test(first.error) ? null : recommendMachine(loads.filter((load) => load.id !== place.machine && canHostSessions(load)))
  if (next === null) return { machine: place.machine, error: first.error, ...moved }
  const second = await open(next)
  const why = `the first try on ${nameOf(place.machine)} failed`
  return second.error ? { machine: next, error: `${second.error} (${why} too: ${first.error})` } : { machine: next, moved: `${why}: ${first.error}` }
}

const loadLine = (load: MachineLoad, name: string) => {
  if (!isReady(load)) return `- ${name}: not usable now (${load.problems[0] ?? 'does not answer'})`
  if (load.herdr !== true) return `- ${name}: no herdr installed, so no sessions there`
  if (overCeiling(load)) return `- ${name}: full, CPU ${percent(cpuBusy(load))} with a limit of ${percent(ceilingOf(load))}, so no new sessions there`
  const disk = load.freeDiskBytes === null ? '' : `, ${Math.round(load.freeDiskBytes / GB)} GB disk free`
  const limit = load.ceiling === undefined ? '' : ` (limit ${percent(load.ceiling)})`
  return `- ${name}: ${Math.round(load.freeMemBytes / GB)} GB memory free of ${Math.round(load.totalMemBytes / GB)}, CPU ${Math.round(cpuBusy(load) * 100)}% of ${load.cpus} cores${limit}${disk}, ${load.sessions} Claude running${load.last ? ', use it only when the others are full' : ''}`
}

export const machinesText = (loads: readonly MachineLoad[], names: readonly NamedMachine[], opened: readonly OpenedSession[], here: string): string => {
  const nameOf = (id: string) => names.find((machine) => machine.id === id)?.name ?? id
  const best = recommendMachine(loads.filter(canHostSessions))
  const live = opened.filter((session) => !session.error)
  return [
    `Machines you can open Claude sessions on (you run on ${here}; load measured just now):`,
    ...(loads.length > 0 ? loads.map((load) => loadLine(load, nameOf(load.id))) : ['- the load could not be measured right now']),
    best ? `The freest is ${nameOf(best)}.` : 'No machine has room for a new session right now.',
    'To hand work to a separate Claude session, in herdr on any of these machines: push the branch it should start from to GitHub, then write one line on its own:',
    '[session] {"machine": "<name>", "name": "<agent name, lower case, e.g. ancr-1234-s1>", "branch": "<new branch for it>", "base": "<pushed branch it starts from, default master>", "prompt": "<everything it needs: the task, the spec folder, and to run speckit-converge and then the polishing-a-branch skill in full before it opens its draft pull request>"}',
    'Choose the machine yourself from the load above: prefer the freest, spread several sessions over the machines, and keep a session on your own machine only when it needs files that are not pushed. The app opens each session after your answer ends; if your machine is not usable it picks the freest one and says so. You cannot reach the other machines yourself; follow those sessions through their branches and pull requests on GitHub.',
    ...(live.length > 0 ? [`Sessions you opened: ${live.map((session) => `${session.name} on ${nameOf(session.machine)} (${session.branch})`).join(', ')}.`] : []),
  ].join('\n')
}

// Between two full blocks: enough to choose a machine, for a lead that already knows how to open a session.
export const machinesLine = (loads: readonly MachineLoad[], names: readonly NamedMachine[], here: string): string => {
  const nameOf = (id: string) => names.find((machine) => machine.id === id)?.name ?? id
  const best = recommendMachine(loads.filter(canHostSessions))
  const full = loads.filter((load) => !canHostSessions(load) || overCeiling(load)).map((load) => nameOf(load.id))
  const now = loads.length === 0 ? 'the load could not be measured right now' : [best ? `the freest is ${nameOf(best)}` : 'no machine has room for a new session', full.length > 0 && best ? `no room on ${full.join(', ')}` : ''].filter(Boolean).join('; ')
  return `Machines (you run on ${here}): ${now}. A [session] {…} line still opens a Claude session there, in the form the app gave you.`
}

export const sessionsNotice = (opened: readonly OpenedSession[], names: readonly NamedMachine[]): string => {
  const nameOf = (id: string) => names.find((machine) => machine.id === id)?.name ?? id
  return opened
    .map((session) =>
      session.error
        ? `Claude could not start ${session.name}: ${session.error}`
        : `Claude started ${session.name} in a terminal on ${nameOf(session.machine)}, on branch ${session.branch}.${session.moved ? ` Moved there because ${session.moved}.` : ''}`,
    )
    .join('\n')
}

export const sessionPrefix = (ticket: string | null) => `${(ticket ?? 'work').toLowerCase()}-`

export const sliceSessions = (order: readonly string[], sessions: readonly OpenedSession[], ticket: string | null): Record<string, OpenedSession> =>
  Object.fromEntries(
    order.flatMap((id) => {
      const session = sessions.findLast((candidate) => !candidate.error && candidate.name === `${sessionPrefix(ticket)}${id.toLowerCase()}`)
      return session ? [[id, session]] : []
    }),
  )

export type SliceSessionState = 'opening' | 'open' | 'failed'

export interface SliceSession {
  state: SliceSessionState
  note: string
}

export const sliceSessionStates = (order: readonly string[], sessions: readonly OpenedSession[], opening: readonly string[], ticket: string | null, names: readonly NamedMachine[]): Record<string, SliceSession> => {
  const nameOf = (id: string) => names.find((machine) => machine.id === id)?.name ?? id
  return Object.fromEntries(
    order.flatMap((id): [string, SliceSession][] => {
      const name = `${sessionPrefix(ticket)}${id.toLowerCase()}`
      if (opening.includes(name)) return [[id, { state: 'opening', note: 'Claude is starting' }]]
      const session = sessions.findLast((candidate) => candidate.name === name)
      if (!session) return []
      return [[id, session.error ? { state: 'failed', note: `Claude did not start on ${nameOf(session.machine)}: ${session.error}` } : { state: 'open', note: `Claude works on it on ${nameOf(session.machine)}` }]]
    }),
  )
}
