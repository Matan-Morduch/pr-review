import path from 'node:path'
import {
  bugCandidates,
  buildDesk,
  cleanAreas,
  type DeskArea,
  isDeskArea,
  PROJECT_CODE,
  type ProjectAreas,
  type DeskCandidate,
  type DeskItem,
  type DeskMark,
  type DeskMarks,
  improvementCandidates,
  orchestratorCandidate,
  prCandidates,
  ticketBugCandidates,
  workCandidates,
} from '../src/hub/desk.ts'
import { jobSummary, needsYou } from '../src/hub/jobs.ts'
import { isFinished } from '../src/hub/hubFold.ts'
import { investigationState } from '../src/work/work.ts'
import { hiddenByWait, waitCandidates } from '../src/hub/waits.ts'
import { activeWaits } from './waits.ts'
import { loadHub } from './hub.ts'
import { loadInbox, markInbox } from './inbox.ts'
import { listImprovements } from './improvements.ts'
import { allJobs } from './jobs.ts'
import { loadOrchestrator } from './orchestrator.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { listWork } from './work.ts'
import { deskFromInbox, inboxKeyOf } from '../src/factory/inboxDesk.ts'
import type { InboxView } from '../src/factory/inboxTypes.ts'
import { clampSnooze } from '../src/hub/snooze.ts'

const FILE = path.join(DATA_DIR, 'desk.json')
const KEY = /^(pr|bug|tbug|imp|orch|work|devtest):[\w.:#/-]{1,200}$/
const KEEP_MARKS_MS = 30 * 24 * 60 * 60 * 1000

export const readDeskMarks = async (): Promise<DeskMarks> => {
  const stored = (await readJson(FILE)) as Partial<DeskMarks> | null
  if (stored?.since) return { since: stored.since, marks: stored.marks ?? {}, areas: cleanAreas(stored.areas) }
  const fresh = { since: new Date().toISOString(), marks: {} }
  await writeJson(FILE, fresh)
  return fresh
}

export const deskMarks = async () => (await readDeskMarks()).marks

let writing: Promise<unknown> = Promise.resolve()
const change = (apply: (stored: DeskMarks) => DeskMarks): Promise<DeskMarks> => {
  const next = writing.then(async () => {
    const stored = apply(await readDeskMarks())
    await writeJson(FILE, stored)
    return stored
  })
  writing = next.catch(() => undefined)
  return next
}

const settled = async <T>(work: Promise<T>, fallback: T, what: string): Promise<T> =>
  work.catch((error: unknown) => {
    console.error(`[pr-review] desk could not read ${what}`, error)
    return fallback
  })

export const gatherDesk = async (): Promise<{ candidates: DeskCandidate[]; order: string[] }> => {
  const hub = await settled(loadHub(false), { projects: [], linear: false, viewer: '', syncedAt: '' }, 'the projects')
  const live = hub.projects.filter((project) => !isFinished(project))
  const finished = new Set(hub.projects.filter(isFinished).map((project) => project.ticket))
  const [jobs, work, perProject] = await Promise.all([
    settled(allJobs(), [], 'the jobs'),
    settled(listWork(), { items: [] }, 'the work items'),
    Promise.all(
      live.map(async (project) => {
        const [improvements, orchestrator] = await Promise.all([
          settled(listImprovements(project.ticket), { items: [] }, `${project.ticket} improvements`),
          settled(loadOrchestrator(project.ticket), null, `${project.ticket} orchestrator`),
        ])
        return {
          ticket: project.ticket,
          improvements: improvements.items,
          orchestrator,
        }
      }),
    ),
  ])
  const candidates = [
    ...perProject.flatMap((entry) => (entry.orchestrator ? [orchestratorCandidate(entry.orchestrator)].filter((row): row is DeskCandidate => row !== null) : [])),
    ...bugCandidates(jobs, finished),
    ...ticketBugCandidates(
      jobs.map((job) => ({ ...job, needsYou: needsYou(job), summary: jobSummary(job) })),
      finished,
      Object.fromEntries(hub.projects.flatMap((project) => project.tickets.map((entry) => [entry.id, entry.title]))),
    ),
    ...prCandidates(hub.projects),
    ...perProject.flatMap((entry) =>
      improvementCandidates(
        entry.ticket,
        entry.improvements,
        jobs.filter((job) => job.ticket === entry.ticket),
      ),
    ),
    ...workCandidates(work.items, investigationState),
  ]
  const waits = await settled(activeWaits(), [], 'the waits')
  const shown = [...candidates.filter((candidate) => !hiddenByWait(waits, candidate)), ...waitCandidates(waits, new Date())]
  return { candidates: shown, order: hub.projects.map((project) => project.ticket) }
}

export interface DeskView {
  items: DeskItem[]
  areas: ProjectAreas
  inbox: InboxView
}

// The Inbox decides what needs you; the Desk only adds what is running and what you opened earlier.
export const loadDesk = async (): Promise<DeskView> => {
  const [{ candidates, order }, marks, inbox] = await Promise.all([gatherDesk(), readDeskMarks().catch((): DeskMarks => ({ since: new Date().toISOString(), marks: {} })), loadInbox()])
  const now = new Date()
  return { items: deskFromInbox(inbox, buildDesk(candidates, marks, now, order), marks, order, now), areas: marks.areas ?? {}, inbox }
}

const INBOX_ACTION: Record<string, Record<string, unknown>[]> = { done: [{ action: 'clear' }], ignore: [{ action: 'snooze', untilWhat: 'change' }], unignore: [{ action: 'unsnooze' }, { action: 'unmute' }], snooze: [{ action: 'snooze' }], unsnooze: [{ action: 'unsnooze' }] }

const markRow = async (key: string, body: Record<string, unknown>): Promise<DeskView> => {
  const steps = INBOX_ACTION[String(body.action)]
  if (!steps) throw new HttpError(400, 'Unknown desk action')
  for (const step of steps) await markInbox({ ...step, key, ...(body.action === 'snooze' ? { until: body.until } : {}) })
  return loadDesk()
}

export const projectAreas = async (): Promise<ProjectAreas> => (await readDeskMarks()).areas ?? {}

export const tagProjectArea = async (body: Record<string, unknown>): Promise<DeskView> => {
  const project = typeof body.project === 'string' ? body.project.toUpperCase() : ''
  if (!PROJECT_CODE.test(project)) throw new HttpError(400, 'Unknown project')
  if (body.area !== null && !isDeskArea(body.area)) throw new HttpError(400, 'Unknown area')
  const area: DeskArea | null = body.area
  await change((stored) => {
    const { [project]: _dropped, ...rest } = stored.areas ?? {}
    return { ...stored, areas: area ? { ...rest, [project]: area } : rest }
  })
  return loadDesk()
}

const requireKey = (value: unknown): string => {
  if (typeof value !== 'string' || !KEY.test(value)) throw new HttpError(400, 'Unknown desk item')
  return value
}

const prune = (marks: Record<string, DeskMark>, now: number): Record<string, DeskMark> =>
  Object.fromEntries(
    Object.entries(marks).filter(([, mark]) => {
      const times = [mark.touched, mark.snoozed].filter((time): time is string => typeof time === 'string').map(Date.parse)
      return times.length === 0 ? mark.seen !== undefined || mark.done !== undefined : Math.max(...times) > now - KEEP_MARKS_MS
    }),
  )

export const markDesk = async (body: Record<string, unknown>): Promise<DeskView> => {
  const row = typeof body.key === 'string' ? inboxKeyOf(body.key) : null
  if (row !== null) return markRow(row, body)
  const key = requireKey(body.key)
  const sig = typeof body.sig === 'string' ? body.sig.slice(0, 600) : undefined
  const now = new Date()
  const until = typeof body.until === 'string' ? (clampSnooze(new Date(body.until), now)?.toISOString() ?? null) : null
  await change((stored) => {
    const before = stored.marks[key] ?? {}
    const after: DeskMark =
      body.action === 'open'
        ? {
            ...before,
            touched: now.toISOString(),
            ...(sig ? { seen: sig } : {}),
          }
        : body.action === 'done'
          ? { ...(sig ? { done: sig, seen: sig } : {}) }
          : body.action === 'ignore' && sig
            ? { ...before, ignored: sig, seen: sig }
            : body.action === 'unignore'
              ? { ...before, ignored: undefined }
              : body.action === 'snooze' && until
                ? { ...before, snoozed: until }
                : body.action === 'unsnooze'
                  ? { ...before, snoozed: undefined }
                  : (() => {
                      throw new HttpError(400, 'Unknown desk action')
                    })()
    return {
      ...stored,
      marks: prune({ ...stored.marks, [key]: after }, now.getTime()),
    }
  })
  return loadDesk()
}
