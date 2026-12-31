import { placesOf } from '../src/factory/projectOf.ts'
import { freeSlots, startableSlices } from '../src/factory/itemWork.ts'
import { fits, type MachineLoad } from '../src/hub/machinePick.ts'
import { type Priority, priorityOf } from '../src/hub/priority.ts'
import { type NamedMachine, type OpenedSession, openPlaced, type SessionRequest, sessionsNotice, waitingNotice } from '../src/work/sessions.ts'
import { decideWaiting, holdOf, homeOf, type Waiter, type WaitingSession, type WaitReason, waitText } from '../src/work/waiting.ts'
import { titleOf, type WorkItem } from '../src/work/work.ts'
import { isPaused, levelOfBuild, trackedTickets } from './autopilot.ts'
import { shownHub } from './hub.ts'
import { allMachines, machineLoads } from './machines.ts'
import { readPriorities } from './priorities.ts'
import { archivedProjects } from './projectSettings.ts'
import { openOn } from './sessions.ts'
import { HttpError } from './store.ts'
import { change, copyBoards, goOnWithout, listWork, setSessionLine } from './work.ts'

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
// Longer than one opening can take. After it, a session that a restart cut off is looked for on its machine.
const CUT_OFF_MS = 5 * 60_000
// A lead can still be writing an answer from before its waiting session started, and ask for it once more.
const ASKED_TWICE_MS = 30 * 60_000

type Item = WorkItem & { running: boolean }

export interface InLineFacts {
  level: Priority
  project: string
  closed: boolean
}

export interface OpenAnswer {
  error?: string
  // The machine did not answer, so the session may or may not be there.
  lost?: boolean
}

export interface WaitingDeps {
  items: () => Promise<Item[]>
  change: (id: string, apply: (item: WorkItem) => WorkItem) => Promise<WorkItem>
  facts: () => Promise<(item: WorkItem) => InLineFacts>
  // Its next part starts without your click.
  byItself: (item: WorkItem) => Promise<boolean>
  loads: () => Promise<MachineLoad[]>
  machines: () => Promise<readonly NamedMachine[]>
  open: (item: string, request: SessionRequest, machine: string) => Promise<OpenAnswer>
  // A session that waited did not open after all: the build that counts on it goes on without it.
  failed: (item: string) => Promise<unknown>
  paused: () => Promise<boolean>
  clock: () => number
}

interface Live {
  machine: string
  level: Priority
  project: string
  // The one who asked for it says how it went.
  isTold: boolean
  done: Promise<OpenedSession | null>
}

const keyOf = (item: string, name: string) => `${item} ${name}`
const withSession = (item: WorkItem, name: string, apply: (session: WaitingSession) => WaitingSession | null): WorkItem => ({
  ...item,
  waiting: (item.waiting ?? []).flatMap((session) => (session.request.name === name ? [apply(session)].filter((kept): kept is WaitingSession => kept !== null) : [session])),
})
const say = (item: WorkItem, text: string, at: string): WorkItem => (text ? { ...item, messages: [...item.messages, { role: 'claude', text: `The app: ${text}`, at }] } : item)
const isSame = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)

export const createWaiting = (deps: WaitingDeps) => {
  const live = new Map<string, Live>()
  // One look at a time, from the machines to the saved claim, so two of them never give away the same place or open the same session.
  let turn: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = turn.then(work)
    turn = next.catch(() => undefined)
    return next
  }
  const iso = () => new Date(deps.clock()).toISOString()

  const claim = async (id: string, name: string, machine: string, pick?: (session: WaitingSession) => WaitingSession): Promise<WaitingSession | null> => {
    let claimed: WaitingSession | null = null
    await deps.change(id, (item) => {
      claimed = null
      if (item.archived) return item
      return withSession(item, name, (session) => (session.opening ? session : (claimed = { ...(pick?.(session) ?? session), opening: { at: iso(), machine } })))
    })
    return claimed
  }

  const openClaimed = (id: string, session: WaitingSession, place: { machine: string; moved?: string }, line: Pick<Live, 'level' | 'project' | 'isTold'> & { mayMove: boolean }, loads: readonly MachineLoad[], names: readonly NamedMachine[]) => {
    const { request } = session
    const run = async (): Promise<OpenedSession | null> => {
      let lost: string | null = null
      const open = async (machine: string): Promise<{ error?: string }> => {
        if (machine !== place.machine) await deps.change(id, (item) => withSession(item, request.name, (known) => ({ ...known, opening: { at: iso(), machine } })))
        const answer = await deps.open(id, request, machine)
        lost = answer.lost ? machine : null
        // It opened there before the app lost sight of it.
        return session.unsure === machine && /an agent named .* already runs there/.test(answer.error ?? '') ? {} : answer
      }
      const placed = await openPlaced(place, line.mayMove, loads, names, open)
      const unsure: string | null = placed.error ? lost : null
      if (unsure !== null) {
        await deps.change(id, (item) => withSession(item, request.name, ({ opening: _opening, ...known }) => ({ ...known, unsure, why: { kind: 'down', machine: unsure } })))
        return null
      }
      const opened: OpenedSession = { name: request.name, branch: request.branch, at: iso(), ...placed }
      const notice = sessionsNotice([opened], names)
      console.log(`[pr-review] session for ${id}: ${notice}`)
      await deps.change(id, (item) => say({ ...withSession(item, request.name, () => null), sessions: [...(item.sessions ?? []), opened].slice(-40) }, line.isTold ? notice : '', opened.at))
      return opened
    }
    const key = keyOf(id, request.name)
    const done = run()
      .catch((error: unknown) => (console.error(`[pr-review] ${key} could not be opened`, error), null))
      .finally(() => live.delete(key))
    live.set(key, { machine: place.machine, level: line.level, project: line.project, isTold: line.isTold, done })
    if (line.isTold) void done.then((opened) => (opened?.error ? deps.failed(id) : undefined)).catch((error: unknown) => console.error(`[pr-review] ${id} could not go on without ${request.name}`, error))
  }

  // Parts that are ready and wait for a place, before any session is written for them.
  const expectedOf = async (item: Item, { level, project, closed }: InLineFacts): Promise<Waiter[]> => {
    if (closed || level === 'low' || item.launch?.mode !== 'herdr') return []
    const slices = item.launch.noRoom && !item.running ? startableSlices(item, deps.clock()) : []
    const isLaunching = item.running && item.step?.name === 'launch'
    const count = isLaunching ? 1 : slices.length > 0 && (await deps.byItself(item)) ? Math.min(slices.length, freeSlots(item, item.launch.parallel, slices.length)) : 0
    const since = Date.parse(item.launch.noRoomSince ?? item.launch.at) || 0
    return Array.from({ length: count }, (_, at) => ({ item: item.id, name: `part ${at + 1}`, project, level, wanted: item.machine, lead: item.machine, since, expected: true }))
  }

  const look = (fresh: { id: string; names: readonly string[] } | null = null): Promise<void> =>
    inTurn(async () => {
      const items = await deps.items()
      const isFresh = (id: string, name: string) => fresh?.id === id && fresh.names.includes(name)
      const all = items.flatMap((item) => (item.waiting ?? []).map((session) => ({ item, session })))
      if (all.length === 0) return
      const [loads, names, factsOf, paused] = await Promise.all([deps.loads(), deps.machines(), deps.facts(), deps.paused()])
      const now = deps.clock()
      const wait = async (id: string, session: WaitingSession, why: WaitReason) => {
        if (!isSame(session.why, why)) await deps.change(id, (item) => withSession(item, session.request.name, (known) => (known.opening ? known : { ...known, why })))
      }

      const line: Waiter[] = []
      const saved = new Map<string, WaitingSession>()
      for (const { item, session } of all) {
        const { name } = session.request
        const { level, project, closed } = factsOf(item)
        if (live.has(keyOf(item.id, name)) || closed) continue
        if (session.opening && now - Date.parse(session.opening.at) < CUT_OFF_MS) continue
        const lostOn = session.opening?.machine ?? session.unsure
        if (lostOn) {
          // It may be there already, so no other machine is asked by itself, and nothing else decides about its place.
          if (paused) continue
          const hold = holdOf(loads.find((load) => load.id === lostOn), lostOn)
          if (hold) {
            if (session.unsure === lostOn && !session.opening && isSame(session.why, hold)) continue
            await deps.change(item.id, (current) => withSession(current, name, ({ opening: _opening, ...known }) => ({ ...known, unsure: lostOn, why: hold })))
            continue
          }
          if (session.opening) await deps.change(item.id, (current) => withSession(current, name, ({ opening: _opening, ...known }) => known))
          const claimed = await claim(item.id, name, lostOn, (known) => ({ ...known, unsure: lostOn }))
          if (claimed) openClaimed(item.id, claimed, { machine: lostOn }, { level, project, mayMove: false, isTold: true }, loads, names)
          continue
        }
        saved.set(keyOf(item.id, name), session)
        line.push({ item: item.id, name, project, level, wanted: session.request.machine, lead: item.machine, since: Date.parse(session.since) || 0, closed, fresh: isFresh(item.id, name) })
      }
      const expected = paused ? [] : (await Promise.all(items.map((item) => expectedOf(item, factsOf(item))))).flat()
      for (const decided of decideWaiting({ waiters: [...line, ...expected], loads, names, opening: [...live.values()], now, paused })) {
        const { item, name, level, project } = decided.waiter
        const session = saved.get(keyOf(item, name))
        if (!session || decided.waiter.expected) continue
        if ('wait' in decided) {
          await wait(item, session, decided.wait)
          continue
        }
        const claimed = await claim(item, name, decided.start.machine)
        if (claimed) openClaimed(item, claimed, decided.start, { level, project, mayMove: level !== 'low', isTold: !isFresh(item, name) }, loads, names)
      }
    })

  // Saved before anything else happens with them. A name that waits already keeps its place in the line.
  const request = async (id: string, requests: readonly SessionRequest[]): Promise<number> => {
    if (requests.length === 0) return 0
    const at = iso()
    await deps.change(id, (item) => {
      const before = item.waiting ?? []
      const kept = before.map((session) => ({ ...session, request: (session.opening || session.unsure ? undefined : requests.find((asked) => asked.name === session.request.name)) ?? session.request }))
      const isOpen = (asked: SessionRequest) => (item.sessions ?? []).some((session) => !session.error && session.name === asked.name && session.branch === asked.branch && Date.parse(at) - Date.parse(session.at) < ASKED_TWICE_MS)
      const added = requests.filter((asked) => !isOpen(asked) && !before.some((session) => session.request.name === asked.name)).map((asked): WaitingSession => ({ request: asked, since: at, why: null }))
      return { ...item, waiting: [...kept, ...added] }
    })
    const names = requests.map((asked) => asked.name)
    await look({ id, names }).catch((error: unknown) => console.error(`[pr-review] the sessions of ${id} wait: the machines could not be read`, error))
    const going = names.flatMap((name) => live.get(keyOf(id, name)) ?? [])
    const opened = (await Promise.all(going.map((session) => session.done.then((result) => (session.isTold ? null : result))))).filter((session): session is OpenedSession => session !== null)
    const machines = await deps.machines()
    let waits = 0
    await deps.change(id, (item) => {
      const waiting = (item.waiting ?? []).filter((session) => names.includes(session.request.name))
      waits = waiting.length
      return say(item, [sessionsNotice(opened, machines), waitingNotice(waiting, machines, deps.clock())].filter(Boolean).join('\n\n'), iso())
    })
    return waits + opened.filter((session) => !session.error).length
  }

  // Your click: it starts whatever the line says, on that machine and no other.
  const startNow = async (id: string, name: string, wanted: string | null): Promise<void> =>
    inTurn(async () => {
      const item = (await deps.items()).find((candidate) => candidate.id === id)
      const session = item?.waiting?.find((candidate) => candidate.request.name === name)
      if (!item || !session) throw new HttpError(409, 'It does not wait any more. Reload the page.')
      if (session.opening) throw new HttpError(409, 'It is starting already')
      if (item.archived) throw new HttpError(409, 'This item is closed. Open it again first.')
      const [loads, names, factsOf] = await Promise.all([deps.loads(), deps.machines(), deps.facts()])
      const home = session.unsure ?? homeOf({ wanted: session.request.machine, lead: item.machine }, loads, names)
      const machine = wanted ?? home
      const nameOf = (one: string) => names.find((known) => known.id === one)?.name ?? one
      if (!names.some((known) => known.id === machine)) throw new HttpError(400, 'Choose one of the machines')
      const load = loads.find((known) => known.id === machine)
      const hold = holdOf(load, machine)
      if (hold) throw new HttpError(409, `Nothing started. ${waitText(hold, nameOf, deps.clock()).split('. ')[0]}.`)
      if (machine !== home && load && !fits(load)) throw new HttpError(409, `Nothing started. ${nameOf(machine)} has no room any more.`)
      const claimed = await claim(id, name, machine, (known) => ({ ...known, request: { ...known.request, machine } }))
      if (!claimed) throw new HttpError(409, 'It is starting already')
      const { level, project } = factsOf(item)
      openClaimed(id, claimed, { machine }, { level, project, mayMove: false, isTold: true }, loads, names)
    })

  return { look, request, startNow, opening: () => live.size }
}

// The project of a piece of work, as every page names it, with its place in the line.
export const inLineFacts = async (): Promise<(item: WorkItem) => InLineFacts> => {
  const [priorities, hub, archived, tracked] = await Promise.all([readPriorities(), shownHub().catch(() => ({ projects: [] })), archivedProjects(), trackedTickets()])
  const places = placesOf(hub.projects)
  const gone = new Set(archived.flatMap((project) => [project.ticket, ...(project.tickets ?? [])]).filter((ticket) => !tracked.has(ticket)))
  return (item) => {
    const own = item.ticket ?? item.project
    const project = own ? places.of(own, item.project ?? null).project : null
    // A sub-ticket you gave a priority of its own keeps it.
    const level = priorityOf(priorities, item.ticket && priorities[item.ticket] ? item.ticket : project?.id)
    return { level, project: project?.name || titleOf(item), closed: item.archived || [item.ticket, project?.id].some((ticket) => ticket != null && gone.has(ticket)) }
  }
}

const waiting = createWaiting({
  items: async () => (await listWork(true)).items,
  change,
  facts: inLineFacts,
  byItself: async (item) => (await levelOfBuild(item.ticket)) === 'self',
  loads: async () => (await machineLoads(REPO, true)).loads,
  machines: allMachines,
  open: async (item, request, machineId) => {
    const machine = (await allMachines()).find((known) => known.id === machineId)
    if (!machine) return { error: `${machineId} is not one of the machines` }
    return openOn(request, machine, () => copyBoards(item, machine.host))
  },
  failed: goOnWithout,
  paused: isPaused,
  clock: Date.now,
})

setSessionLine({ request: waiting.request, isLow: async (item) => (await inLineFacts())(item).level === 'low' })

export const lookAtWaiting = (): Promise<void> => waiting.look()
export const openingCount = waiting.opening

export const startWaitingNow = async (body: Record<string, unknown>): Promise<{ ok: true }> => {
  if (typeof body.id !== 'string' || typeof body.name !== 'string') throw new HttpError(400, 'Which session?')
  await waiting.startNow(body.id, body.name, typeof body.machine === 'string' ? body.machine : null)
  return { ok: true }
}
