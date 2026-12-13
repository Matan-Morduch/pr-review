import path from 'node:path'
import { events } from './events.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { registerTimer, timerStates } from './timers.ts'
import { type ActionId, cleanLevels, decide, type Decision, type Levels, levelsOfToday, type LimitReached, limitReached, type Limits, newLevels, type Policy, START_LIMITS } from '../src/factory/autopilot.ts'
import { AUTOPILOT_RUN, countToday } from '../src/factory/autopilotRecord.ts'
import { cleanWorkHours, START_WORK_HOURS, type WorkHours } from '../src/factory/sendQueue.ts'
import { type MissedTimer, missedText, missedTimers } from '../src/factory/watchdog.ts'

const FILE = path.join(DATA_DIR, 'autopilot.json')

export interface Dropped {
  at: string
  why: string
}

export interface ProjectPolicy {
  levels: Levels
  // Set when an existing project got its table: follow-ups of older work stay as they were until you change the table.
  since: string | null
  dropped?: Partial<Record<ActionId, Dropped>>
}

export interface AutopilotStore {
  paused: string | null
  limits: Limits
  workHours: WorkHours
  onForNew: boolean
  standalone: ProjectPolicy & { on: boolean }
  projects: Record<string, ProjectPolicy>
}

type OldProjects = Record<string, { settings?: { auto?: boolean } }>

// The switch itself stays in automation.json, where the pages that exist today read and write it.
export const firstStore = (automation: OldProjects | null, tracked: string[], now: string): AutopilotStore => {
  const old = automation ?? {}
  const tickets = automation ? [...new Set([...Object.keys(old), ...tracked])] : tracked
  return {
    paused: null,
    limits: START_LIMITS,
    workHours: START_WORK_HOURS,
    onForNew: true,
    // A fix of an alert did everything by itself until now; only looking into new alerts is new, and that waits for your switch.
    standalone: { on: tickets.length === 0, levels: tickets.length === 0 ? newLevels() : levelsOfToday(true), since: now },
    projects: Object.fromEntries(tickets.map((ticket) => [ticket, { levels: levelsOfToday(old[ticket]?.settings?.auto ?? true), since: now }])),
  }
}

const load = async (): Promise<AutopilotStore> => {
  const stored = (await readJson(FILE)) as Partial<AutopilotStore> | null
  if (stored) {
    const fresh = firstStore(null, [], new Date().toISOString())
    return { ...fresh, ...stored, limits: { ...fresh.limits, ...stored.limits }, standalone: { ...fresh.standalone, on: false, ...stored.standalone }, projects: stored.projects ?? {} }
  }
  const [automation, projects] = await Promise.all([readJson(path.join(DATA_DIR, 'automation.json')), readJson(path.join(DATA_DIR, 'projects.json'))])
  const first = firstStore((automation as { projects?: OldProjects } | null)?.projects ?? null, ((projects as { projects?: { ticket: string }[] } | null)?.projects ?? []).map((project) => project.ticket), new Date().toISOString())
  await writeJson(FILE, first)
  return first
}

let writing: Promise<unknown> = Promise.resolve()
const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
  const next = writing.then(work)
  writing = next.catch(() => undefined)
  return next
}

export const readAutopilot = (): Promise<AutopilotStore> => inTurn(load)

export const changeAutopilot = (apply: (store: AutopilotStore) => AutopilotStore): Promise<AutopilotStore> =>
  inTurn(async () => {
    const before = await load()
    const after = apply(before)
    if (after !== before) await writeJson(FILE, after)
    return after
  })

export const policyOfProject = (store: AutopilotStore, ticket: string): ProjectPolicy => {
  const found = store.projects[ticket]
  return found ? { ...found, levels: cleanLevels(found.levels, newLevels()) } : { levels: newLevels(), since: null }
}

// A project gets its table the first time the app meets it, so a later change of the defaults never changes it behind your back.
export const giveTable = async (ticket: string, standalone = false): Promise<{ added: boolean; on: boolean }> => {
  let added = false
  const store = await changeAutopilot((before) => {
    if (before.projects[ticket]) return before
    added = true
    return { ...before, projects: { ...before.projects, [ticket]: { levels: standalone ? before.standalone.levels : newLevels(), since: null } } }
  })
  return { added, on: store.onForNew }
}

export const todaysCount = async (now = Date.now()) => countToday(await events.all(), now)

export const limitToday = async (): Promise<LimitReached> => limitReached(await todaysCount(), (await readAutopilot()).limits)

export const isPaused = async (): Promise<boolean> => (await readAutopilot()).paused !== null

// For the timers that start Claude without a project of Autopilot.
export const unlessPaused = (run: () => unknown) => async (): Promise<void> => {
  if (!(await isPaused())) await run()
}

export const mayRunCommands = async (ticket: string | null): Promise<boolean> => {
  const store = await readAutopilot()
  return (ticket && store.projects[ticket] ? policyOfProject(store, ticket) : store.standalone).levels['run-command'] !== 'never'
}

// For the few places that start a run outside the candidates: rollout watches and scheduled reads.
export const mayStart = async (ticket: string, on: boolean, action: ActionId): Promise<Decision> => {
  const [store, today] = await Promise.all([readAutopilot(), todaysCount()])
  return decide(action, { policy: { on, levels: policyOfProject(store, ticket).levels }, paused: store.paused !== null, today, limits: store.limits })
}

export const noteRun = (run: { project: string; action: ActionId | 'watch'; key: string; run: string; text: string; counts?: boolean; subject?: string }): Promise<unknown> =>
  events
    .append({ type: AUTOPILOT_RUN, by: 'app', ticket: run.project, text: run.text, data: { project: run.project, action: run.action, key: run.key, run: run.run, counts: run.counts !== false, subject: run.subject ?? null } })
    .catch((error: unknown) => console.error('[pr-review] could not write to the event log', error))

const LIMIT_TEXT = { cap: 'Daily cap reached', budget: 'Budget reached' }
export interface LimitNews {
  reached: 'cap' | 'budget'
  at: string
  text: string
}

const sameDay = (left: string, right: number) => new Date(left).toDateString() === new Date(right).toDateString()

// The first moment today's limit was reached is noted once; until midnight, or until you raise the limit, nothing new starts.
let noting: Promise<unknown> = Promise.resolve()
export const limitNews = (): Promise<LimitNews | null> => {
  const next = noting.then(readLimitNews)
  noting = next.catch(() => undefined)
  return next
}

const readLimitNews = async (): Promise<LimitNews | null> => {
  const now = Date.now()
  const [store, today, all] = await Promise.all([readAutopilot(), todaysCount(now), events.all()])
  const reached = limitReached(today, store.limits)
  if (!reached) return null
  const text = reached === 'cap' ? `${today.runs} of ${store.limits.runsPerDay} runs today` : `$${today.cost.toFixed(2)} of $${store.limits.budgetPerDay} today`
  const noted = all.findLast((event) => event.type === 'autopilot.limit' && event.data?.reached === reached && sameDay(event.at, now))
  const at = noted?.at ?? (await events.append({ type: 'autopilot.limit', by: 'app', text: `${LIMIT_TEXT[reached]} · Autopilot paused · ${text}`, data: { reached } })).at
  return { reached, at, text }
}

export const missedNow = (): MissedTimer[] => missedTimers(timerStates(), Date.now())

const reported = new Set<string>()
const watch = () => {
  const missed = missedNow()
  const names = new Set(missed.map((timer) => timer.name))
  for (const name of reported) if (!names.has(name)) reported.delete(name)
  for (const timer of missed) {
    if (reported.has(timer.name)) continue
    reported.add(timer.name)
    events.note({ type: 'timer.missed', by: 'app', text: missedText(timer), data: { timer: timer.name, missed: timer.missed } })
  }
}
registerTimer({ name: 'watchdog', label: 'Watchdog', everyMs: 60_000, safety: 'harmless', run: watch })

const numberIn = (value: unknown, low: number, high: number, before: number, what: string): number => {
  if (value === undefined) return before
  if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high) throw new HttpError(400, `${what}: use a number from ${low} to ${high}`)
  return value
}

export const cleanLimits = (value: unknown, before: Limits): Limits => {
  const given = (value ?? {}) as Partial<Record<keyof Limits, unknown>>
  return { runsPerDay: Math.round(numberIn(given.runsPerDay, 0, 1000, before.runsPerDay, 'Runs a day')), budgetPerDay: numberIn(given.budgetPerDay, 0, 10_000, before.budgetPerDay, 'Budget a day') }
}

export const cleanHours = (value: unknown, before: WorkHours): WorkHours => {
  const hours = cleanWorkHours(value, before)
  if (!hours) throw new HttpError(400, 'Work hours need at least one day, and a start before the end')
  return hours
}

const withoutChanged = (dropped: ProjectPolicy['dropped'], before: Levels, after: Levels): ProjectPolicy['dropped'] =>
  Object.fromEntries(Object.entries(dropped ?? {}).filter(([action]) => before[action as ActionId] === after[action as ActionId]))

export const changedPolicy = (before: ProjectPolicy, levels: unknown): ProjectPolicy => {
  const next = cleanLevels(levels, before.levels)
  return { levels: next, since: null, dropped: withoutChanged(before.dropped, before.levels, next) }
}

export const dropToAsk = async (ticket: string, action: ActionId, why: string): Promise<boolean> => {
  let dropped = false
  await changeAutopilot((store) => {
    const before = policyOfProject(store, ticket)
    if (before.levels[action] !== 'self') return store
    dropped = true
    return { ...store, projects: { ...store.projects, [ticket]: { ...before, levels: { ...before.levels, [action]: 'ask' }, dropped: { ...before.dropped, [action]: { at: new Date().toISOString(), why } } } } }
  })
  return dropped
}

export type { Policy }
