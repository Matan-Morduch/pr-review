import path from 'node:path'
import { PROJECT_CODE } from '../src/hub/desk.ts'
import type { ArchivedProject, ProjectRow, ProjectsView } from '../src/factory/settings/projects.ts'
import { automationState, saveAutomationSettings } from './automation.ts'
import { projectAreas, tagProjectArea } from './desk.ts'
import { loadHub, readProjects, removeProject, restoreProject, shownHub } from './hub.ts'
import { listMachines, setProjectMachine } from './machines.ts'
import { shareCpuNow } from './cpuGroups.ts'
import { readPriorities, savePriority } from './priorities.ts'
import { trackedTickets } from './autopilot.ts'
import { priorityOf } from '../src/hub/priority.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'

const FILE = path.join(DATA_DIR, 'archived-projects.json')

interface Archived extends ArchivedProject {
  addedAt: string
  position: number
  // What it was made of, so that a later bug can still find it.
  tickets?: string[]
  prs?: { repo: string; number: number }[]
}

const readArchived = async (): Promise<Archived[]> => {
  const stored = ((await readJson(FILE)) as { projects?: unknown } | null)?.projects
  return Array.isArray(stored) ? stored.filter((entry): entry is Archived => typeof entry?.ticket === 'string' && typeof entry?.archivedAt === 'string') : []
}

export const archivedProjects = readArchived

// Tickets of archived projects, unless you track them again.
export const goneTickets = async (): Promise<Set<string>> => {
  const [archived, tracked] = await Promise.all([readArchived(), trackedTickets()])
  return new Set(archived.flatMap((project) => [project.ticket, ...(project.tickets ?? [])]).filter((ticket) => !tracked.has(ticket)))
}

let writing: Promise<unknown> = Promise.resolve()
const oneAtATime = <T>(work: () => Promise<T>): Promise<T> => {
  const next = writing.then(work)
  writing = next.catch(() => undefined)
  return next
}

const requireProject = (value: unknown): string => {
  const ticket = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (!PROJECT_CODE.test(ticket)) throw new HttpError(400, 'Enter a ticket id like ANCR-1234')
  return ticket
}

export const projectSettings = async (): Promise<ProjectsView> => {
  const [hub, machines, areas, archived, stored, priorities] = await Promise.all([shownHub(), listMachines(null), projectAreas(), readArchived(), readProjects(), readPriorities()])
  const projects = await Promise.all(
    stored.projects.map(async ({ ticket }): Promise<ProjectRow> => {
      const { settings } = await automationState(ticket)
      const known = hub.projects.find((project) => project.ticket === ticket)
      return { ticket, title: known?.title ?? '', machine: machines.projects[ticket] ?? null, slackChannel: settings.slackChannel, readChannels: settings.readChannels, fullstack: settings.fullstack, area: areas[ticket] ?? null, priority: priorityOf(priorities, ticket) }
    }),
  )
  const here = new Set(projects.map((project) => project.ticket))
  return { projects, archived: archived.filter(({ ticket }) => !here.has(ticket)).map(({ ticket, title, archivedAt }) => ({ ticket, title, archivedAt })) }
}

const requireKnown = async (value: unknown): Promise<string> => {
  const ticket = requireProject(value)
  if (!(await readProjects()).projects.some((project) => project.ticket === ticket)) throw new HttpError(404, `${ticket} is not one of your projects`)
  return ticket
}

// Only the fields that are sent change; the machine goes first because it is the one that can be refused.
export const saveProjectSettings = async (value: unknown, body: Record<string, unknown>): Promise<ProjectsView> => {
  const ticket = await requireKnown(value)
  if (body.machine !== undefined) await setProjectMachine({ ticket, machine: body.machine })
  if (body.slackChannel !== undefined || body.readChannels !== undefined || body.fullstack !== undefined) {
    const { settings } = await automationState(ticket)
    await saveAutomationSettings(ticket, { ...settings, ...(body.slackChannel !== undefined ? { slackChannel: body.slackChannel } : {}), ...(body.readChannels !== undefined ? { readChannels: body.readChannels } : {}), ...(body.fullstack !== undefined ? { fullstack: body.fullstack } : {}) })
  }
  if (body.priority !== undefined) {
    await savePriority(ticket, body.priority)
    shareCpuNow()
  }
  if (body.area !== undefined) await tagProjectArea({ project: ticket, area: body.area })
  return projectSettings()
}

export const archiveProject = (value: unknown): Promise<ProjectsView> =>
  oneAtATime(async () => {
    const ticket = await requireKnown(value)
    const { projects } = await readProjects()
    const position = projects.findIndex((project) => project.ticket === ticket)
    const known = (await loadHub(false)).projects.find((project) => project.ticket === ticket)
    const entry: Archived = { ticket, title: known?.title ?? '', archivedAt: new Date().toISOString(), addedAt: projects[position].addedAt, position, tickets: (known?.tickets ?? []).map((entry) => entry.id), prs: (known?.prs ?? []).map(({ repo, number }) => ({ repo, number })) }
    await writeJson(FILE, { projects: [entry, ...(await readArchived()).filter((one) => one.ticket !== ticket)] })
    await removeProject(ticket)
    return projectSettings()
  })

export const restoreArchived = (value: unknown): Promise<ProjectsView> =>
  oneAtATime(async () => {
    const ticket = requireProject(value)
    const archived = await readArchived()
    const entry = archived.find((one) => one.ticket === ticket)
    if (!entry) throw new HttpError(404, `${ticket} is not archived`)
    await restoreProject({ ticket, addedAt: entry.addedAt ?? entry.archivedAt }, entry.position ?? 0)
    await writeJson(FILE, { projects: archived.filter((one) => one.ticket !== ticket) })
    return projectSettings()
  })
