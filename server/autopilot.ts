import path from 'node:path'
import { events } from './events.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { registerTimer, timerStates } from './timers.ts'
import { type ActionId, cleanLevels, decide, type Decision, isAction, type Level, type Levels, levelsOfToday, newLevels, type Policy, rowOf } from '../src/factory/autopilot.ts'
import { askLevels, levelOf, matchesAll, tableOfFollower } from '../src/factory/autopilotLevels.ts'
import { type Answers, chosenOf, cleanAnswers, type SetupKind, settledLevels, withAnswers, withChosen } from '../src/factory/autopilotSetup.ts'
import { WORK_ID } from '../src/work/work.ts'
import { STANDALONE } from '../src/factory/autopilotWork.ts'
import { buildProjectOf } from '../src/factory/nextSlicesAsk.ts'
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
  // Rows you set yourself, in the table or the questions at the start.
  chosen?: ActionId[]
  // It took the choice for all projects, and changes with it as long as nobody changes its own table.
  follows?: boolean
  // The last Custom table, from before a level replaced it.
  kept?: Levels
}

export interface AutopilotStore {
  paused: string | null
  workHours: WorkHours
  // The choice for all projects. A new project starts with it.
  all: ProjectPolicy & { on: boolean }
  standalone: ProjectPolicy & { on: boolean }
  projects: Record<string, ProjectPolicy>
  // Answers given at the start for a project or a bug that has no table yet: its table starts from them.
  setups?: Record<string, Answers>
  usual?: Partial<Record<SetupKind, Answers>>
}

type OldProjects = Record<string, { settings?: { auto?: boolean } }>

// The switch itself stays in automation.json, where the pages that exist today read and write it.
export const firstStore = (automation: OldProjects | null, tracked: string[], now: string): AutopilotStore => {
  const old = automation ?? {}
  const tickets = automation ? [...new Set([...Object.keys(old), ...tracked])] : tracked
  const fresh = tickets.length === 0
  return {
    paused: null,
    workHours: START_WORK_HOURS,
    all: { on: true, levels: fresh ? askLevels() : newLevels(), since: null },
    // A fix of an alert did everything by itself until now; only looking into new alerts is new, and that waits for your switch.
    standalone: fresh ? { on: true, levels: askLevels(), since: null, follows: true } : { on: false, levels: levelsOfToday(true), since: now },
    projects: Object.fromEntries(tickets.map((ticket) => [ticket, { levels: levelsOfToday(old[ticket]?.settings?.auto ?? true), since: now }])),
  }
}

// Before there was one choice for all projects, a new project started with this table, and `onForNew` was its switch.
type StoredAutopilot = Partial<AutopilotStore> & { onForNew?: boolean }

export const readStored = ({ onForNew, all, ...stored }: StoredAutopilot): AutopilotStore => {
  const choice = { on: onForNew ?? true, levels: newLevels(), since: null, ...all }
  const standalone = { on: false, levels: newLevels(), since: null, ...stored.standalone }
  return {
    ...stored,
    paused: stored.paused ?? null,
    workHours: stored.workHours ?? START_WORK_HOURS,
    all: { ...choice, levels: cleanLevels(choice.levels, newLevels()) },
    standalone: { ...standalone, levels: cleanLevels(standalone.levels, newLevels()) },
    projects: stored.projects ?? {},
  }
}

const load = async (): Promise<AutopilotStore> => {
  const stored = (await readJson(FILE)) as StoredAutopilot | null
  if (stored) return readStored(stored)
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
  return found ? { ...found, levels: settledLevels(found), chosen: chosenOf(found) } : { ...withAnswers({ levels: store.all.levels, chosen: store.all.chosen ?? [] }, store.setups?.[ticket] ?? {}), since: null, follows: true }
}

const withoutSetups = (setups: AutopilotStore['setups'], keys: string[]): AutopilotStore['setups'] => Object.fromEntries(Object.entries(setups ?? {}).filter(([key]) => !keys.includes(key)))

// A project gets its table the first time the app meets it, so a later change of the defaults never changes it behind your back.
export const giveTable = async (ticket: string, standalone = false, work: string | null = null): Promise<{ added: boolean; on: boolean }> => {
  let added = false
  const store = await changeAutopilot((before) => {
    if (before.projects[ticket]) return before
    added = true
    const keys = [ticket, ...(work ? [`work:${work}`] : [])]
    const answers = { ...(work ? before.setups?.[`work:${work}`] : {}), ...before.setups?.[ticket] }
    const table = withAnswers({ levels: (standalone ? before.standalone : before.all).levels, chosen: standalone ? [] : (before.all.chosen ?? []) }, answers)
    const follows = !standalone && matchesAll({ on: before.all.on, ...table }, before.all)
    return { ...before, setups: withoutSetups(before.setups, keys), projects: { ...before.projects, [ticket]: { ...table, since: null, ...(follows ? { follows } : {}) } } }
  })
  return { added, on: store.all.on }
}

export const todaysCount = async (now = Date.now()) => countToday(await events.all(), now)

export const isPaused = async (): Promise<boolean> => (await readAutopilot()).paused !== null

// For the timers that start Claude without a project of Autopilot.
export const unlessPaused = (run: () => unknown) => async (): Promise<void> => {
  if (!(await isPaused())) await run()
}

// The level of "Start the next part of the plan" for a build: its project's table, or the one of the work without a project.
export const levelOfBuild = async (ticket: string | null): Promise<Level> => {
  const [store, tracked] = await Promise.all([readAutopilot(), trackedTickets()])
  const project = buildProjectOf(ticket, tracked)
  return (project === STANDALONE ? store.standalone : policyOfProject(store, project)).levels['next-slices']
}

export const trackedTickets = async (): Promise<Set<string>> => new Set((((await readJson(path.join(DATA_DIR, 'projects.json'))) as { projects?: { ticket: string }[] } | null)?.projects ?? []).map((project) => project.ticket))

export const mayRunCommands = async (ticket: string | null): Promise<boolean> => {
  const store = await readAutopilot()
  return (ticket && store.projects[ticket] ? policyOfProject(store, ticket) : store.standalone).levels['run-command'] !== 'never'
}

// For the few places that start a run outside the candidates: rollout watches and scheduled reads.
export const mayStart = async (ticket: string, on: boolean, action: ActionId): Promise<Decision> => {
  const store = await readAutopilot()
  return decide(action, { policy: { on, levels: policyOfProject(store, ticket).levels }, paused: store.paused !== null })
}

export const noteRun = (run: { project: string; action: ActionId | 'watch'; key: string; run: string; text: string; counts?: boolean; subject?: string }): Promise<unknown> =>
  events
    .append({ type: AUTOPILOT_RUN, by: 'app', ticket: run.project, text: run.text, data: { project: run.project, action: run.action, key: run.key, run: run.run, counts: run.counts !== false, subject: run.subject ?? null } })
    .catch((error: unknown) => console.error('[pr-review] could not write to the event log', error))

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
registerTimer({ name: 'watchdog', label: 'Look if the work of the app stopped', everyMs: 60_000, safety: 'harmless', run: watch })

export const cleanHours = (value: unknown, before: WorkHours): WorkHours => {
  const hours = cleanWorkHours(value, before)
  if (!hours) throw new HttpError(400, 'The times for messages need at least one day, and a start before the end')
  return hours
}

const withoutChanged = (dropped: ProjectPolicy['dropped'], before: Levels, after: Levels): ProjectPolicy['dropped'] =>
  Object.fromEntries(Object.entries(dropped ?? {}).filter(([action]) => before[action as ActionId] === after[action as ActionId]))

const givenRows = (levels: unknown): ActionId[] =>
  Object.entries(typeof levels === 'object' && levels !== null ? levels : {}).flatMap(([action, level]) => (isAction(action) && rowOf(action).levels.includes(level as Level) ? [action] : []))

export const changedPolicy = (before: ProjectPolicy, levels: unknown): ProjectPolicy => {
  const next = cleanLevels(levels, before.levels)
  const isCustom = (table: Levels) => levelOf({ on: true, levels: table }) === 'custom'
  const kept = isCustom(next) ? undefined : isCustom(before.levels) ? before.levels : before.kept
  return { levels: next, since: null, ...(kept ? { kept } : {}), dropped: withoutChanged(before.dropped, before.levels, next), chosen: withChosen(before.chosen ?? [], givenRows(levels)) }
}

export const followsAll = (store: AutopilotStore, table: ProjectPolicy, on: boolean): boolean => table.follows === true && matchesAll({ ...table, on }, store.all)

const followed = (table: ProjectPolicy, before: Levels, after: Levels): ProjectPolicy => ({ ...changedPolicy(table, tableOfFollower(table, before, after)), follows: true })

export const withFollowing = (store: AutopilotStore, ticket: string): AutopilotStore => ({ ...store, projects: { ...store.projects, [ticket]: { ...changedPolicy(policyOfProject(store, ticket), store.all.levels), follows: true } } })
export const withStandaloneFollowing = (store: AutopilotStore): AutopilotStore => ({ ...store, standalone: { ...changedPolicy(store.standalone, store.all.levels), on: store.all.on, follows: true } })

// Only the projects that follow it change with it; every other table stays as it is.
export const withAll = (store: AutopilotStore, change: { on: boolean; levels: unknown }, following: readonly string[]): AutopilotStore => {
  const all = { ...changedPolicy(store.all, change.levels), on: change.on }
  const moved = (table: ProjectPolicy) => followed(table, store.all.levels, all.levels)
  return {
    ...store,
    all,
    standalone: followsAll(store, store.standalone, store.standalone.on) ? { ...moved(store.standalone), on: all.on } : store.standalone,
    projects: { ...store.projects, ...Object.fromEntries(following.map((ticket) => [ticket, moved(policyOfProject(store, ticket))])) },
  }
}

const TICKET = /^[A-Z][A-Z0-9]*-\d+$/
const MAX_SETUPS = 200
const SETUP_KINDS: readonly SetupKind[] = ['project', 'bug', 'task']

const setupKeyOf = (body: Record<string, unknown>): string => {
  if (typeof body.ticket === 'string' && TICKET.test(body.ticket)) return body.ticket
  if (typeof body.work === 'string' && WORK_ID.test(body.work)) return `work:${body.work}`
  throw new HttpError(400, 'Which project or bug are the answers for?')
}

// The answers at the start are the same table rows: a project that has its table takes them at once, any other one when it gets its table.
export const saveSetup = (body: Record<string, unknown>): Promise<AutopilotStore> => {
  const key = setupKeyOf(body)
  const kind = SETUP_KINDS.find((known) => known === body.kind) ?? (key.startsWith('work:') ? 'bug' : 'project')
  const answers = cleanAnswers(kind, body.answers)
  return changeAutopilot((store) => {
    const usual = body.remember === true ? { ...store.usual, [kind]: answers } : store.usual
    const found = store.projects[key]
    if (found) return { ...store, usual, projects: { ...store.projects, [key]: { ...found, ...withAnswers(found, answers), since: null } } }
    const setups = Object.entries({ ...withoutSetups(store.setups, [key]), [key]: { ...store.setups?.[key], ...answers } }).slice(-MAX_SETUPS)
    return { ...store, usual, setups: Object.fromEntries(setups) }
  })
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

// "Always do this": this one row, and nothing else of the table. `since` stays, so older work of other rows does not start with it.
export const setAlways = async (ticket: string, action: ActionId): Promise<boolean> => {
  let always = false
  await changeAutopilot((store) => {
    const before = policyOfProject(store, ticket)
    always = rowOf(action).levels.includes('self') && before.levels[action] !== 'never'
    if (!always || before.levels[action] === 'self') return store
    return { ...store, projects: { ...store.projects, [ticket]: { ...before, levels: { ...before.levels, [action]: 'self' }, chosen: withChosen(before.chosen ?? [], [action]) } } }
  })
  return always
}

export const askAgain = async (ticket: string, action: ActionId): Promise<void> => {
  await changeAutopilot((store) => {
    const before = policyOfProject(store, ticket)
    return before.levels[action] === 'self' ? { ...store, projects: { ...store.projects, [ticket]: { ...before, levels: { ...before.levels, [action]: 'ask' } } } } : store
  })
}

export type { Policy }
