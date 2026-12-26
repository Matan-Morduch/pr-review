import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { isEscalation } from '../src/hub/automation.ts'
import type { PrRef } from '../src/lib/prRef.ts'
import { type TicketFacts, type TrackView, isTrackKind, kindOfTicket, relatedOf, stageOfPrState, ticketOfPr, trackedOf, kindOfPage, trackedWork } from '../src/factory/trackPr.ts'
import { worldIds } from '../src/factory/itemWorld.ts'
import { TICKET } from '../src/work/work.ts'
import { watchStandaloneFix, watchNewProject } from './automation.ts'
import { ensureProjectFor, loadHub, loadTicketFacts } from './hub.ts'
import { loadWorld } from './items.ts'
import { allJobs } from './jobs.ts'
import { machineIdOfPr, placements, setProjectMachine } from './machines.ts'
import { DATA_DIR, HttpError, readJson } from './store.ts'
import { rememberTracked } from './trackedPrs.ts'
import { listWork, saveNewWork, type WorkView } from './work.ts'

export interface TrackPrFacts {
  title: string
  bodyHtml: string
  state: string
  headRef: string
  url: string
  reviewDecision?: string | null
}

interface ReviewTarget {
  worktree: string
  sessionId: string
  started: boolean
}

const reviewFile = (ref: PrRef) => path.join(DATA_DIR, `${ref.owner}__${ref.repo}__${ref.number}.review.json`)

const sessionOf = async (ref: PrRef): Promise<ReviewTarget | null> => {
  const target = ((await readJson(reviewFile(ref))) as { target?: Partial<ReviewTarget> } | null)?.target
  return target && typeof target.sessionId === 'string' && typeof target.worktree === 'string' ? { worktree: target.worktree, sessionId: target.sessionId, started: target.started === true } : null
}

const readTicket = async (ticket: string | null): Promise<{ found: TicketFacts | null; linearError: string | null }> => {
  if (!ticket) return { found: null, linearError: null }
  try {
    const found = await loadTicketFacts(ticket)
    return { found, linearError: found ? null : `${ticket} was not found in Linear` }
  } catch (error) {
    return { found: null, linearError: error instanceof Error ? error.message : String(error) }
  }
}

const cleanTicket = (value: unknown): string | null => {
  const typed = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (!typed) return null
  if (!TICKET.test(typed)) throw new HttpError(400, 'Enter a ticket id like ANCR-1234')
  return typed
}

// Read only. `typed` is a ticket you pasted when the PR names none, or another one.
// Without `full` it asks nothing of Linear: enough for the PR page to say Track or Open.
export const trackView = async (ref: PrRef, pr: TrackPrFacts, typed: unknown, full = true): Promise<TrackView> => {
  const ticket = cleanTicket(typed) ?? ticketOfPr({ title: pr.title, headRef: pr.headRef, body: pr.bodyHtml })
  const [hub, { items }, { found, linearError }, session, stored, jobs] = await Promise.all([loadHub(false), listWork(), full ? readTicket(ticket) : { found: null, linearError: null }, sessionOf(ref), placements(), allJobs()])
  const tracked = trackedOf({ repo: `${ref.owner}/${ref.repo}`, number: ref.number, ticket }, items, hub.projects, jobs)
  return {
    pr: { url: pr.url, state: pr.state, stage: stageOfPrState(pr) },
    ticket,
    found,
    kind: kindOfTicket(found ?? (ticket ? { labels: [] } : null)),
    related: found ? relatedOf(found, hub.projects).filter((project) => project.ticket !== ticket) : [],
    session: session ? { machine: machineIdOfPr(stored, ref) } : null,
    // Read as the item page reads it, so the link names the page that opens. Only an item of its own has the link.
    tracked: tracked?.id.startsWith('work:') ? { ...tracked, kind: kindOfPage(worldIds(await loadWorld(async () => hub)), tracked.id) } : tracked,
    linearError,
  }
}

// Nothing runs and Linear is not changed: the item is written, the ticket's project is followed, and the PR's Claude becomes the item's.
export const trackPr = async (ref: PrRef, pr: TrackPrFacts, body: Record<string, unknown>): Promise<{ id: string; work: WorkView }> => {
  const view = await trackView(ref, pr, body.ticket)
  if (view.tracked) throw new HttpError(409, `This PR is already tracked in ${view.tracked.title}`)
  if (!view.pr.stage) throw new HttpError(409, 'This PR is closed, so there is nothing to carry on')
  const kind = isTrackKind(body.kind) ? body.kind : view.kind
  const ticket = kind === 'task' ? null : view.ticket
  if (kind !== 'task' && !ticket) throw new HttpError(400, 'A bug, an escalation or a feature needs its ticket; paste it, or track it as a task')
  const project = typeof body.project === 'string' && body.project ? body.project.toUpperCase() : null
  if (project && !view.related.some((related) => related.ticket === project) && !(await loadHub(false)).projects.some((candidate) => candidate.ticket === project)) throw new HttpError(400, `${project} is not one of your projects`)
  const session = await sessionOf(ref)
  const machine = machineIdOfPr(await placements(), ref)
  const id = `w-${randomBytes(6).toString('hex')}`
  const projectState = ticket ? await ensureProjectFor(ticket) : null
  if (ticket && projectState === 'added') {
    await setProjectMachine({ ticket, machine }).catch((error: unknown) => {
      if (!(error instanceof HttpError && error.status === 409)) throw error
    })
    if (kind === 'feature') await watchNewProject(ticket)
    else await watchStandaloneFix(ticket, id)
  }
  if (ticket && kind !== 'feature') await rememberTracked(ticket, kind === 'escalation' && !isEscalation(view.found?.labels))
  const title = view.found?.title ?? pr.title
  const work = await saveNewWork(trackedWork({ id, at: new Date().toISOString(), kind, ticket, title, pr, machine, session, project: kind === 'feature' ? null : project, projectState }))
  console.log(`[pr-review] ${ref.owner}/${ref.repo}#${ref.number} tracked as ${kind}${ticket ? ` ${ticket}` : ''}${project ? ` under ${project}` : ''}`)
  return { id: `work:${id}`, work }
}
