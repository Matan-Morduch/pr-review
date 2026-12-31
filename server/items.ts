import path from 'node:path'
import { type Items, readItems } from '../src/factory/items.ts'
import { EMPTY_WORLD, type ItemMarks, NO_MARKS, type World } from '../src/factory/itemWorld.ts'
import type { ItemDetail, WorkItemView } from '../src/factory/itemTypes.ts'
import { healthOf, type SessionHealth, type TimelineRow, timelineOf } from '../src/factory/itemTimeline.ts'
import { idOfSearch, prId } from '../src/factory/ids.ts'
import { doneItemIds, idsOfArchivedProjects } from '../src/factory/itemDone.ts'
import type { InboxFacts } from '../src/factory/inboxTypes.ts'
import { nextStepsOf } from '../src/factory/nextSteps.ts'
import { archivedProjects } from './projectSettings.ts'
import { cardOfBug, bugTicketsOf } from '../src/factory/itemWorld.ts'
import { type Finding, findingOfAlert, findingOfJob } from '../src/factory/itemBug.ts'
import { type Hub, withMergeQueue, withRunningClaude } from '../src/hub/hub.ts'
import { isPaused, policyOfProject, readAutopilot } from './autopilot.ts'
import { automationFacts } from './automation.ts'
import { allDevtestQuestionMarks } from './devtestMarks.ts'
import { activeRuns } from './claude.ts'
import { events } from './events.ts'
import { terminalsNow } from './herdrAgents.ts'
import { loadHub, shownHub } from './hub.ts'
import { allImprovements } from './improvements.ts'
import { allJobs, jobLaneSession } from './jobs.ts'
import { allMachines, DEFAULT_MACHINE, knownDown, machineIn, machineOfProject, placements, shownLoads } from './machines.ts'
import { prStates } from './prStates.ts'
import { outsidePrs } from '../src/factory/outsidePrs.ts'
import { listMergeQueue } from './mergeQueue.ts'
import { allQuestions, orchestratorSession } from './orchestrator.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { openReopened } from './reopenStore.ts'
import { reopenText } from '../src/factory/reopen.ts'
import { stoppedUpdates } from './updates.ts'
import { previewFacts } from './autoPreview.ts'
import { activeWaits } from './waits.ts'
import { knownAlerts, listWork } from './work.ts'

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const MARKS_FILE = path.join(DATA_DIR, 'items.json')

export const readMarks = async (): Promise<ItemMarks> => ({ ...NO_MARKS, ...((await readJson(MARKS_FILE)) as Partial<ItemMarks> | null) })

export const itemMarks = readMarks

let writing: Promise<unknown> = Promise.resolve()
export const changeMarks = (apply: (marks: ItemMarks) => ItemMarks): Promise<ItemMarks> => {
  const next = writing.then(async () => {
    const marks = apply(await readMarks())
    await writeJson(MARKS_FILE, marks)
    return marks
  })
  writing = next.catch(() => undefined)
  return next
}

// One store that cannot be read must not hide every item.
const settled = async <T>(what: string, work: Promise<T>, fallback: T): Promise<T> =>
  work.catch((error: unknown) => {
    console.error(`[pr-review] the items could not read ${what}`, error)
    return fallback
  })

const machineNameOf = (ticket: string): Promise<string | null> => settled('where the work is', machineOfProject(ticket).then((machine) => machine.name), null)

const haltedNow = async (): Promise<World['halted']> => ((await isPaused()) ? 'paused' : null)

// `readHub`: what decides waits for the pull requests as they are now; a page shows the last reading at once.
export const loadWorld = async (readHub: () => Promise<Hub> = () => loadHub(false)): Promise<World> => {
  const [hub, work, jobs, queue, automation, waits, alerts, machines, marks] = await Promise.all([
    settled('the pull requests', readHub(), { projects: [], linear: false, viewer: '', syncedAt: '' }),
    settled('the work items', listWork(true), { items: [] }),
    settled('what Claude did', allJobs(), []),
    settled('the merge queue', listMergeQueue(), { entries: [] }),
    settled('Autopilot', automationFacts(), { projects: {}, rollouts: [], log: [] }),
    settled('the waits', activeWaits(), []),
    settled('the alerts', knownAlerts(), []),
    settled('the machines', allMachines(), []),
    settled('the marks of the items', readMarks(), NO_MARKS),
  ])
  const [reopened, stored, down, stopped, halted] = await Promise.all([settled('the reopened features', openReopened(), []), settled('where the work is', placements(), { machines: [], projects: {}, prs: {} }), settled('the machines that are down', knownDown(), []), settled('the stopped updates', stoppedUpdates(), []), settled('Autopilot', haltedNow(), null)])
  const [asked, questions, pilot, devtestQuestions] = await Promise.all([settled('the requests', allImprovements(), {}), settled('the open questions', allQuestions(hub.projects.map((project) => project.ticket)), []), settled('Autopilot', readAutopilot(), null), settled('the questions of the test on demo', allDevtestQuestionMarks(), [])])
  const improvements = Object.fromEntries(hub.projects.map(({ ticket }) => [ticket, asked[ticket] ?? []]))
  const outside = await settled('pull requests outside your projects', prStates(outsidePrs({ projects: hub.projects, work: work.items, improvements, jobs })), {})
  return {
    ...EMPTY_WORLD,
    prStates: outside,
    previewTests: await settled('the tests on a preview', previewFacts(hub.projects, hub.viewer), {}),
    now: Date.now(),
    viewer: hub.viewer,
    projects: withMergeQueue(withRunningClaude(hub.projects, activeRuns()), queue.entries),
    work: work.items,
    jobs,
    queue: queue.entries,
    rollouts: automation.rollouts,
    automation: automation.projects,
    waits,
    improvements,
    alerts,
    machines: Object.fromEntries(machines.map((machine) => [machine.id, machine.name])),
    marks,
    halted,
    down,
    reopened: Object.fromEntries(reopened.map((entry) => [entry.ticket, { by: entry.by, isBug: entry.bug !== null, text: reopenText(entry, Date.now()), at: entry.at }])),
    updatesStopped: Object.fromEntries(stopped.map((update) => [prId(update.repo, update.number), update.reason])),
    places: { features: stored.projects, usual: DEFAULT_MACHINE },
    questions,
    devtestQuestions,
    terminals: terminalsNow(),
    loads: work.items.some((item) => !item.archived && (item.waiting ?? []).length > 0) ? await settled('the load of the machines', shownLoads(REPO), []) : [],
    checkDemo: pilot ? Object.fromEntries(Object.keys(automation.projects).map((ticket) => [ticket, policyOfProject(pilot, ticket).levels['check-demo']])) : {},
    restack: pilot ? Object.fromEntries(Object.keys(automation.projects).map((ticket) => [ticket, policyOfProject(pilot, ticket).levels.restack])) : {},
  }
}

export const currentItems = async (): Promise<Items> => readItems(await loadWorld())

// What the Inbox leaves out: whatever is left of an item you closed, archived or saw finish.
// And the steps that only an item itself asks for.
export const itemsForInbox = async (): Promise<Required<Pick<InboxFacts, 'doneItems' | 'nextSteps'>>> => {
  const [world, archived] = await Promise.all([loadWorld(shownHub), archivedProjects()])
  const items = readItems(world).list()
  return { doneItems: [...doneItemIds(items), ...idsOfArchivedProjects(archived.map((project) => project.ticket))], nextSteps: nextStepsOf(items) }
}

export const listItems = async (): Promise<{ items: WorkItemView[] }> => {
  const world = await loadWorld(shownHub)
  const items = readItems(world).list()
  const places = await settled('where the work is', placements(), null)
  return { items: items.map((item) => (item.machine || (!item.ticket && !item.project) ? item : { ...item, machine: places && machineIn(places, item.project ?? item.ticket ?? '').name })) }
}

export interface ItemChat {
  via: 'work' | 'lead' | 'bug' | 'project'
  // What the chat routes need: the work item's id, the project's ticket, the bug's ticket.
  work: string | null
  project: string | null
  bug: string | null
  machine: string | null
  health: SessionHealth | null
}

export interface ItemAnswer {
  item: ItemDetail
  finding: Finding | null
  timeline: TimelineRow[]
  chat: ItemChat | null
  earlierAttempts: string[]
}

const chatOf = async (world: World, item: ItemDetail): Promise<ItemChat | null> => {
  const runs = (await events.all()).filter((event) => event.type === 'run.finished')
  const health = (session: string | null, since: string | null) => healthOf(runs, session, since)
  const work = item.workId ? world.work.find((candidate) => candidate.id === item.workId) : undefined
  if (work) {
    const lead = work.kind === 'ticket' && work.slices.length > 0 && item.ticket !== null && world.projects.some((project) => project.ticket === item.ticket)
    return { via: lead ? 'lead' : 'work', work: work.id, project: item.ticket, bug: null, machine: work.machineName, health: health(work.sessionId, work.createdAt) }
  }
  if (item.kind === 'bug' && item.ticket && item.project) {
    const session = await settled('what Claude did', jobLaneSession(item.project, item.ticket), null)
    return { via: 'bug', work: null, project: item.project, bug: item.ticket, machine: await machineNameOf(item.project), health: health(session, null) }
  }
  if (item.kind === 'feature' && item.ticket) return { via: 'project', work: null, project: item.ticket, bug: null, machine: await machineNameOf(item.ticket), health: health((await orchestratorSession(item.ticket).catch(() => null))?.sessionId ?? null, null) }
  return null
}

export const loadItem = async (wanted: string): Promise<ItemAnswer> => {
  const world = await loadWorld(shownHub)
  const items = readItems(world)
  const item = items.detail(wanted.startsWith('?') ? (idOfSearch(wanted) ?? '') : wanted)
  if (!item) throw new HttpError(404, 'This item does not exist any more')
  const work = item.workId ? (world.work.find((candidate) => candidate.id === item.workId) ?? null) : null
  const owner = item.project ? world.projects.find((project) => project.ticket === item.project) : undefined
  const bug = owner && item.kind === 'bug' ? bugTicketsOf(world, owner).find((candidate) => candidate.id === item.ticket) : undefined
  const card = bug && owner ? cardOfBug(world, bug, owner.ticket) : null
  const bugPrs = card ? [...card.openPrs, ...card.mergedPrs].map((number) => ({ repo: owner?.prs.find((pr) => pr.number === number)?.repo ?? owner?.prs[0]?.repo ?? '', number })) : []
  const { log } = await settled('Autopilot', automationFacts(), { projects: {}, rollouts: [], log: [] })
  const rows = await events.select({ limit: 5000 })
  const machine = item.machine ?? (item.ticket || item.project ? await machineNameOf(item.project ?? item.ticket ?? '') : null)
  const answered = { ...item, machine }
  return {
    item: answered,
    finding: card?.finding ? findingOfJob(card.finding) : work ? findingOfAlert(work) : null,
    timeline: timelineOf(world, answered, rows, log, bugPrs),
    chat: await chatOf(world, answered),
    earlierAttempts: items.ids.items.get(item.id)?.earlierAttempts ?? [],
  }
}

export const itemsRoute = async (method: string, url: URL): Promise<unknown> => {
  if (url.pathname === '/items' && method === 'GET') return listItems()
  if (url.pathname === '/item' && method === 'GET') {
    const old = ['work', 'project'].some((key) => url.searchParams.has(key)) ? url.search : null
    return loadItem(old ?? url.searchParams.get('id') ?? '')
  }
  throw new HttpError(404, 'Unknown item route')
}

