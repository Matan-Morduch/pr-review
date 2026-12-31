import { ANSWER_SCRIPT, HERDR_SCRIPT } from './herdrScript.ts'
import { promoted } from '../src/work/promote.ts'
import { parseDemoCheckAdvice } from '../src/factory/featureCheck.ts'
import { registerTimer } from './timers.ts'
import { acceptRecommended, answerDecision, DECISION_SCOPES, DecisionError, type DecisionScope, decisionsOf, decisionsText, replaceDecisions, unsentDecisions, withDecisions } from '../src/work/decisions.ts'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { type AlertChannels, type AlertFrom, alertFrom, alertsShown, isWatching, type StoredAlertChannels } from '../src/hub/alertChannels.ts'
import { alertChannels, alertChannelsView, channelsOnly, learnChannelIds } from './alertChannels.ts'
import { watchNewProject, watchStandaloneFix } from './automation.ts'
import { isPaused, unlessPaused } from './autopilot.ts'
import { noteMovesOf, rememberStates } from './ticketMoves.ts'
import { currentRun, type OnFinish, startRun, stopRun } from './claude.ts'
import { assignTicketToMe, ensureProjectFor, loadBugDetail, myOpenTickets, type OpenTicket } from './hub.ts'
import { allMachines, investigationMachine, type Machine, machineById, machineOfProject, machineRoom, teamMachine, usableMachine } from './machines.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { bump } from './topics.ts'
import { workTopic } from '../src/lib/topics.ts'
import { COMMON, runRemoteNode } from './vm.ts'
import { branchPr, machinesPrompt } from './sessions.ts'
import { isOpening, movedWaiting, waitsUnder } from '../src/work/waiting.ts'
import { nextReaders, readerFirst, shouldReadElsewhere, triedReaders } from '../src/work/designReaders.ts'
import { designAsked, designRule, leadDesignRead } from '../src/work/leadDesign.ts'
import { type SessionRequest, sessionRequests, sliceSessions } from '../src/work/sessions.ts'
import { ACCESS_SCRIPT } from './accessScript.ts'
import { placeDatabaseWork, withVpnReason } from './vpn.ts'
import { needsDatabase } from '../src/hub/vpn.ts'
import { parseJobResult } from '../src/hub/jobs.ts'
import { reachedSteps } from '../src/hub/agentSteps.ts'
import { freeSlots, nextStepOf } from '../src/factory/itemWork.ts'
import { answerAudit, auditAnswersText, buildBlock, withSplitAudits } from '../src/work/buildGate.ts'
import { planBlock, planReview, refreshedPrints } from '../src/work/planReview.ts'
import { mergeMarks, sliceMarks } from '../src/work/buildProgress.ts'
import { blockedIn, type BuildGoal, doneIn, nextGoal, PROGRESS_TOOL_CALLS, startGoal } from '../src/work/buildGoal.ts'
import { afterTaskChat, hasOldPlan, parseTaskPlan, parseTaskReport, taskStartedAt } from '../src/work/task.ts'
import { leadItem, takeQueue } from '../src/work/lead.ts'
import {
  type AlertEntry,
  answerText,
  titleFromAnswer,
  withoutTitleLine,
  branchFor,
  canvasLinksIn,
  afterDesignRead,
  staleAfterDesign,
  syncSpecText,
  unreadDesign,
  cleanLink,
  emptyWork,
  readsLinkFirst,
  linkKind,
  markContextSent,
  parseAlert,
  parseAlerts,
  visibleAlerts,
  mergeAlerts,
  olderAlerts,
  parseAlertChecks,
  ALERT_WINDOW_HOURS,
  orderAlerts,
  parseAudits,
  parseCheck,
  parseCreatedTicket,
  parseDesign,
  parseFix,
  parseIdea,
  parseQuestions,
  parseSlices,
  startedIn,
  parseSpecDir,
  parseTicketDraft,
  parseUnderstand,
  pickMachine,
  launchModeOf,
  readySlices,
  stackOrder,
  canOpenStage,
  safeFileName,
  shapeWork,
  type StepName,
  ticketOfLinks,
  TICKET,
  titleOf,
  unsentContext,
  WORK_ID,
  type QueuedMessage,
  type WorkItem,
  type WorkKind,
  STEP_LABEL,
  ticketsOfWork,
  fixTicketOf,
  alertToReuse,
  atOnceOf,
} from '../src/work/work.ts'
import {
  alertsPrompt,
  answerPrompt,
  clarifyAgainPrompt,
  askPrompt,
  takeoverPrompt,
  withFeatureNotes,
  checkPrompt,
  createTicketPrompt,
  designPrompt,
  fixPrompt,
  ideaDecidePrompt,
  resolveReplyPrompt,
  ideaTicketPrompt,
  investigatePrompt,
  accessText,
  databaseAccess,
  type Access,
  closePrompt,
  taskPlanPrompt,
  taskRunPrompt,
  taskContinuePrompt,
  withStepContext,
  launchPrompt,
  planPrompt,
  replyPrompt,
  specifyPrompt,
  splitPrompt,
  understandPrompt,
  workIntro,
} from '../src/work/prompts.ts'
import { redoPrompt } from '../src/work/redo.ts'

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const WORK_DIR = path.join(DATA_DIR, 'work')
const ALERTS_FILE = path.join(DATA_DIR, 'work-alerts.json')
const CHECK_FILE = path.join(DATA_DIR, 'work-check.json')
const MAX_NOTES = 100_000
const MAX_FILE_BYTES = 3 * 1024 * 1024
const MAX_FILES = 30
const MAX_MESSAGES = 400
const REMOTE_WORK = '.pr-review/work'

const itemFile = (id: string) => path.join(WORK_DIR, `${id}.json`)
const filesDir = (id: string) => path.join(WORK_DIR, id, 'files')
const designDir = (id: string) => path.join(WORK_DIR, id, 'design')

const requireId = (value: unknown): string => {
  if (typeof value !== 'string' || !WORK_ID.test(value)) throw new HttpError(400, 'Unknown work item')
  return value
}

const readItem = async (id: string): Promise<WorkItem | null> => shapeWork(await readJson(itemFile(id)))

const requireItem = async (id: string): Promise<WorkItem> => {
  const item = await readItem(id)
  if (!item) throw new HttpError(404, 'This work item does not exist')
  return item
}

export const findWork = (id: string): Promise<WorkItem | null> => readItem(requireId(id))

const readItems = async (): Promise<WorkItem[]> => {
  const names = await readdir(WORK_DIR).catch(() => [] as string[])
  return (await Promise.all(names.filter((name) => name.endsWith('.json')).map((name) => readItem(name.slice(0, -5)).catch(() => null)))).filter((item): item is WorkItem => item !== null)
}

// The work item of a feature: the one whose plan was split, else the last one of its ticket.
export const findWorkOf = async (ticket: string): Promise<WorkItem | null> => {
  const items = await readItems()
  return leadItem(items, ticket) ?? items.findLast((item) => item.kind === 'ticket' && item.ticket === ticket) ?? null
}

const queues = new Map<string, Promise<unknown>>()
export const change = (id: string, apply: (item: WorkItem) => WorkItem): Promise<WorkItem> => {
  const next = (queues.get(id) ?? Promise.resolve()).then(async () => {
    const item = apply(await requireItem(id))
    const saved = { ...item, updatedAt: new Date().toISOString(), messages: item.messages.slice(-MAX_MESSAGES) }
    await writeJson(itemFile(id), saved)
    return saved
  })
  queues.set(
    id,
    next.catch(() => undefined),
  )
  return next
}

export const runKey = (id: string, team: boolean) => `${team ? 'work-team' : 'work'}:${id}`

export interface WorkView extends WorkItem {
  running: boolean
  teamRunning: boolean
  machineName: string
  teamMachineName: string | null
  warning: string | null
  sessionsOpening: string[]
  // You approved the plan, and the run that builds is not there yet.
  buildStarting?: boolean
  // Which watched Slack channel an investigation came from.
  alertFrom?: AlertFrom
}

// Between your approval and the run lie seconds on the machine. Only in memory: a start that a restart cut off is yours to press again.
const buildsStarting = new Set<string>()
export const whileBuildStarts = async <T>(id: string, start: () => Promise<T>): Promise<T> => {
  buildsStarting.add(id)
  try {
    return await start()
  } finally {
    buildsStarting.delete(id)
    bump('work', workTopic(id))
  }
}

const viewOf = async (item: WorkItem, known?: Machine[], channels?: StoredAlertChannels): Promise<WorkView> => {
  const machines = known ?? (await allMachines())
  const main = machines.find((machine) => machine.id === item.machine) ?? null
  const team = machines.find((machine) => machine.account === 'team') ?? null
  const needsTeam = item.kind !== 'alert' && item.links.some((link) => link.kind === 'canvas')
  return {
    ...item,
    title: titleOf(item),
    running: currentRun(runKey(item.id, false))?.status === 'running',
    teamRunning: currentRun(runKey(item.id, true))?.status === 'running',
    machineName: main?.name ?? item.machine,
    teamMachineName: (team && readerFirst(item, machines)?.name) ?? team?.name ?? null,
    sessionsOpening: (item.waiting ?? []).filter(isOpening).map((session) => session.request.name),
    ...(buildsStarting.has(item.id) ? { buildStarting: true } : {}),
    ...(item.kind === 'alert' ? { alertFrom: alertFrom(item.links, channels ?? (await alertChannels())) } : {}),
    warning: !main
      ? `The machine ${item.machine} is no longer in Settings → Connections.`
      : needsTeam && !team
        ? 'This work has a design, and no machine with the team account is set up to read it. Add one in Settings → Connections.'
        : null,
  }
}

export const listWork = async (all = false): Promise<{ items: WorkView[] }> => {
  const [items, machines, channels] = await Promise.all([readItems(), allMachines(), alertChannels()])
  const views = await Promise.all(items.filter((item) => all || !item.archived).map((item) => viewOf(item, machines, channels)))
  return { items: views.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)) }
}

export const loadWork = async (id: string): Promise<WorkView> => viewOf(await requireItem(requireId(id)))

export interface Lead {
  id: string
  title: string
  sessionId: string
  key: string
  machine: Machine
  workMessages: number
  queued: { text: string; at: string }[]
  started: boolean
}

// For all projects at once: the work items are read one time, not once for each project.
export const findLeads = async (tickets: readonly string[]): Promise<Map<string, Lead>> => {
  const [items, machines] = await Promise.all([readItems(), allMachines()])
  return new Map(
    tickets.flatMap((ticket): [string, Lead][] => {
      const item = leadItem(items, ticket)
      const machine = item ? machines.find((candidate) => candidate.id === item.machine) : null
      if (!item?.sessionId || !machine) return []
      return [[ticket, { id: item.id, title: titleOf(item), sessionId: item.sessionId, key: runKey(item.id, false), machine, started: item.started, workMessages: item.messages.length, queued: (item.queued ?? []).filter((message) => message.to === 'lead').map((message) => ({ text: message.text, at: message.at })) }]]
    }),
  )
}

export const findLead = async (ticket: string): Promise<Lead | null> => (await findLeads([ticket])).get(ticket) ?? null

export const leadWorktree = async (lead: Lead): Promise<string> => ensureWorktree(await requireItem(lead.id), lead.machine)

// What the owner decided is read from the lead's questions and the test on demo too, which are kept outside this file.
type DecisionsReader = (item: WorkItem) => Promise<string>
let decisionsReader: DecisionsReader | null = null
export const setDecisionsReader = (reader: DecisionsReader) => {
  decisionsReader = reader
}

const decided = async (item: WorkItem): Promise<string> =>
  (await decisionsReader?.(item).catch((error: unknown) => {
    console.error(`[pr-review] ${item.id} could not read what was decided`, error)
    return ''
  })) ?? ''

export const leadIntro = async (lead: Lead, cwd: string): Promise<string | null> => {
  const item = await requireItem(lead.id)
  if (item.started) return null
  await pushFiles(item, lead.machine)
  return [workIntro(item, remoteDir(item.id, 'files'), cwd), takeoverPrompt(item.ticket, item.specDir, await decided(item)), redoPrompt(item)].filter(Boolean).join('\n\n')
}

export const markLeadStarted = (id: string) => change(id, (item) => ({ ...item, started: true, freshLead: undefined, redo: undefined }))

export const startFreshLead = async (id: string): Promise<WorkView> => {
  requireId(id)
  if (currentRun(runKey(id, false))?.status === 'running') throw new HttpError(409, 'Claude is working. Stop it or wait, then start a new conversation.')
  const item = await change(id, (current) => {
    if (current.kind !== 'ticket' || current.slices.length === 0 || !current.sessionId) throw new HttpError(400, 'Only a feature whose plan has parts can start a new conversation')
    return { ...current, previousSessions: [...(current.previousSessions ?? []), current.sessionId], sessionId: randomUUID(), started: false, freshLead: true }
  })
  return viewOf(item)
}

const MAX_QUEUED = 20

export const queueMessage = (id: string, text: string, to: QueuedMessage['to']) =>
  change(id, (item) => ({ ...item, queued: [...(item.queued ?? []), { text, at: new Date().toISOString(), to }].slice(-MAX_QUEUED) }))

export const unqueueMessage = async (id: string, body: Record<string, unknown>): Promise<WorkView> => {
  requireId(id)
  if (typeof body.at !== 'string') throw new HttpError(400, 'Which waiting message?')
  return viewOf(await change(id, (item) => ({ ...item, queued: (item.queued ?? []).filter((message) => message.at !== body.at) })))
}

type LeadSender = (ticket: string, text: string, thenBuild: string | null) => Promise<void>
let leadSender: LeadSender | null = null
export const setLeadSender = (sender: LeadSender) => {
  leadSender = sender
}

export const drainQueue = async (id: string, thenBuild = false): Promise<boolean> => {
  if (currentRun(runKey(id, false))?.status === 'running') return false
  const took: { send: ReturnType<typeof takeQueue>['send']; taken: QueuedMessage[] } = { send: null, taken: [] }
  const item = await change(id, (current) => {
    const next = takeQueue(current.queued ?? [])
    took.send = next.send
    took.taken = (current.queued ?? []).filter((message) => !next.rest.includes(message))
    return next.send ? { ...current, queued: next.rest } : current
  })
  const { send: sending, taken } = took
  if (!sending) return false
  try {
    if (sending.to === 'lead' && item.ticket && leadSender) await leadSender(item.ticket, sending.text, thenBuild ? id : null)
    else await runStep(id, { step: 'ask', text: sending.text, thenBuild })
    return true
  } catch (error) {
    console.error(`[pr-review] the waiting messages of ${id} could not be sent`, error)
    await change(id, (current) => ({ ...current, queued: [...taken, ...(current.queued ?? [])] }))
    return false
  }
}

const designFiles = async (id: string) => {
  const names = await readdir(designDir(id)).catch(() => [] as string[])
  return Promise.all(names.map(async (name) => ({ name, data: (await readFile(path.join(designDir(id), name))).toString('base64') })))
}

const DESIGN_POLL_MS = 2000
const DESIGN_WAIT_MS = 10 * 60_000

// Reads a design nobody has read yet and waits for it. It waits for a running step first, and gives up after a read that brought nothing.
const withDesignRead = async (item: WorkItem, stopped: () => Promise<boolean>): Promise<WorkItem> => {
  if (!(await teamName())) return item
  let asked = false
  let quiet = 0
  for (const until = Date.now() + DESIGN_WAIT_MS; Date.now() < until; ) {
    const now = await requireItem(item.id)
    if (unreadDesign(now).length === 0 || (await stopped())) return now
    const busy = [false, true].some((team) => currentRun(runKey(item.id, team))?.status === 'running') || (asked && now.step?.name === 'design' && now.step.status === 'running')
    quiet = busy ? 0 : quiet + 1
    if (!busy && !asked) {
      asked = true
      await runStep(item.id, { step: 'design' })
    } else if (quiet > 1) return now
    await new Promise((resolve) => setTimeout(resolve, DESIGN_POLL_MS))
  }
  return requireItem(item.id)
}

export interface SavedDesign {
  dir: string
  files: string[]
  readAt: string | null
}

// The saved boards of a ticket's design, put on the machine where a job needs them. Only the machine with the right Claude account can open the link.
export const designOnMachine = async (ticket: string, machine: Machine, { read, stopped }: { read: boolean; stopped: () => Promise<boolean> }): Promise<SavedDesign | null> => {
  const [found] = (await readItems()).filter((item) => item.ticket === ticket && !item.archived && canvasLinks(item).length > 0).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  if (!found) return null
  const item = read ? await withDesignRead(found, stopped).catch((error: unknown) => (console.error(`[pr-review] ${found.id}: the design could not be read before the tests`, error), found)) : found
  const boards = new Set((item.design ?? []).map((board) => safeFileName(board.file ?? '')))
  const saved = await designFiles(item.id)
  const files = saved.some((file) => boards.has(file.name)) ? saved.filter((file) => boards.has(file.name)) : saved
  if (files.length === 0) return null
  const { dir } = await runRemoteNode<{ dir: string }>(PUT_FILES_SCRIPT, { id: item.id, folder: 'design', files }, machine.host)
  return { dir, files: files.map((file) => file.name), readAt: item.designReadAt }
}

// The conversation and what was not pushed stayed on the old machine, so Claude reads the item again and redoes what is missing.
export const moveWork = async (id: string, to: Machine, worktree: string | null, from: string): Promise<void> => {
  const fromName = (await machineById(from))?.name ?? from
  const item = await change(id, (current) => ({
    ...current,
    machine: to.id,
    worktree,
    ...(current.worktree ? { redo: true } : {}),
    files: current.files.map((file) => ({ ...file, sentAt: null })),
    sessions: (current.sessions ?? []).map((session) => (session.machine === from && !session.error ? { ...session, machine: to.id, moved: 'its machine did not answer' } : session)),
    ...(current.waiting ? { waiting: movedWaiting(current.waiting, from, fromName, to.id) } : {}),
    ...(current.started && current.sessionId ? { previousSessions: [...(current.previousSessions ?? []), current.sessionId], sessionId: randomUUID(), started: false, ...(current.slices.length > 0 ? { freshLead: true } : {}) } : {}),
  }))
  const files = await designFiles(id)
  if (files.length > 0) await runRemoteNode(PUT_FILES_SCRIPT, { id: item.id, folder: 'design', files }, to.host)
}

export const continueBuild = async (id: string) => {
  const item = await readItem(id)
  if (item) await keepBuilding(item, '', true)
}

export const workSession = async (id: string): Promise<{ sessionId: string; cwd: string; host: string } | null> => {
  const item = await requireItem(requireId(id))
  const machine = await machineById(item.machine)
  if (!item.sessionId || !item.started || !machine) return null
  return { sessionId: item.sessionId, cwd: await ensureWorktree(item, machine), host: machine.host }
}

const machineFor = async (kind: WorkKind | 'design' | 'check', ticket: string | null): Promise<{ machine: Machine; warning: string | null }> => {
  const project = await machineOfProject(ticket ?? '')
  const picked = pickMachine(kind, await allMachines(), project, kind === 'alert' ? await investigationMachine() : null)
  const { machine, instead } = await usableMachine(picked.machine)
  const reached = instead ? { machine, warning: `${picked.machine.name} does not answer, so this starts on ${machine.name}.` } : picked
  if (!needsDatabase(kind)) return reached
  const place = await placeDatabaseWork(reached.machine)
  return place.note ? { machine: place.machine, warning: [reached.warning, place.note].filter(Boolean).join(' ') } : reached
}

const addToWork = async (id: string, links: WorkItem['links'], notes: string, at: string): Promise<WorkView> => {
  const item = await change(id, (before) => {
    const added = notes.trim() && !before.notes.includes(notes.trim()) ? [before.notes, notes.trim()].filter(Boolean).join('\n\n').slice(0, MAX_NOTES) : before.notes
    const fresh = links.filter((link) => !before.links.some((known) => known.url === link.url))
    return { ...before, links: [...before.links, ...fresh].slice(0, 50), ...(added === before.notes ? {} : { notes: added, notesAt: at }) }
  })
  return viewOf(item)
}

export const createWork = async (body: Record<string, unknown>): Promise<WorkView> => {
  const kind = body.kind === 'ticket' || body.kind === 'idea' || body.kind === 'alert' || body.kind === 'task' ? body.kind : null
  if (!kind) throw new HttpError(400, 'Choose ticket, idea, alert or task')
  const at = new Date().toISOString()
  const links = (Array.isArray(body.links) ? body.links : [])
    .map(cleanLink)
    .filter((url): url is string => url !== null)
    .slice(0, 30)
    .map((url) => ({ url, kind: linkKind(url), addedAt: at, sentAt: null }))
  const notes = typeof body.notes === 'string' ? body.notes.slice(0, MAX_NOTES) : ''
  if (kind === 'alert') {
    const { items } = await listWork()
    const existing = links.map((link) => alertToReuse(items, link.url)).find((item) => item !== null)
    if (existing) return addToWork(existing.id, links, notes, at)
  }
  const typedTicket = typeof body.ticket === 'string' ? body.ticket.trim().toUpperCase() : ''
  const ticket = TICKET.test(typedTicket) ? typedTicket : ticketOfLinks(links)
  const { machine } = await machineFor(kind, ticket)
  const id = `w-${randomBytes(6).toString('hex')}`
  const typed = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : ''
  const detail = kind === 'ticket' && ticket ? await loadBugDetail(ticket).catch(() => null) : null
  // Without a title the page would only show the ticket id until Claude has read the ticket.
  const title = typed || (detail?.title ?? '')
  // Only the team machine can open a claude.ai design, and it is sent there only for a canvas link of the work itself.
  const designs = canvasLinksIn(detail?.description ?? '').filter((url) => !links.some((link) => link.url === url)).map((url) => ({ url, kind: 'canvas' as const, addedAt: at, sentAt: null }))
  const item: WorkItem = { ...emptyWork(id, kind, machine.id, at), title, ticket: kind === 'ticket' ? ticket : null, links: [...links, ...designs], notes, notesAt: notes ? at : null }
  await mkdir(WORK_DIR, { recursive: true })
  await writeJson(itemFile(id), item)
  return viewOf(item)
}

// A work item made whole by its caller, as Track this PR does: nothing runs.
export const saveNewWork = async (item: WorkItem): Promise<WorkView> => {
  await mkdir(WORK_DIR, { recursive: true })
  await writeJson(itemFile(item.id), item)
  return viewOf(item)
}

export const promoteTask = async (id: string, ticket: unknown): Promise<WorkView> => {
  requireId(id)
  if (typeof ticket !== 'string') throw new HttpError(400, 'Enter a ticket id like ANCR-1234')
  const item = await change(id, (before) => {
    try {
      return promoted(before, ticket)
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : String(error))
    }
  })
  return viewOf(item)
}

export const keepPartAnswers = (id: string, answers: NonNullable<WorkItem['partAnswers']>) => change(id, (before) => ({ ...before, partAnswers: [...(before.partAnswers ?? []), ...answers].slice(-200) }))

export const updateWork = async (id: string, body: Record<string, unknown>): Promise<WorkView> => {
  requireId(id)
  const at = new Date().toISOString()
  const item = await change(id, (before) => {
    let next = before
    if (typeof body.notes === 'string' && body.notes !== before.notes) next = { ...next, notes: body.notes.slice(0, MAX_NOTES), notesAt: at }
    if (typeof body.title === 'string') next = { ...next, title: body.title.trim().slice(0, 200) }
    if (typeof body.addLink === 'string') {
      const url = cleanLink(body.addLink)
      if (!url) throw new HttpError(400, 'That is not a web link')
      if (!next.links.some((link) => link.url === url)) next = { ...next, links: [...next.links, { url, kind: linkKind(url), addedAt: at, sentAt: null }].slice(0, 50) }
      if (next.kind === 'ticket' && !next.ticket) next = { ...next, ticket: ticketOfLinks(next.links) }
    }
    if (typeof body.removeLink === 'string') next = { ...next, links: next.links.filter((link) => link.url !== body.removeLink) }
    if (typeof body.ticket === 'string' && next.kind === 'ticket') {
      const ticket = body.ticket.trim().toUpperCase()
      if (!TICKET.test(ticket)) throw new HttpError(400, 'Enter a ticket id like ANCR-1234')
      next = { ...next, ticket }
    }
    if (body.atOnce !== undefined) {
      if (!next.launch) throw new HttpError(409, 'Start the build first; then choose how many parts build at once')
      const atOnce = atOnceOf(body.atOnce, 0)
      if (atOnce === 0) throw new HttpError(400, 'Choose 1 to 8 parts at once, or as many as have room')
      next = { ...next, launch: { ...next.launch, parallel: atOnce } }
    }
    if (typeof body.dropPart === 'string' && /^[A-Z]\d{1,3}[A-Z]?$/.test(body.dropPart)) {
      const others = (next.droppedParts ?? []).filter((id) => id !== body.dropPart)
      next = { ...next, droppedParts: body.needed === true ? others : [...others, body.dropPart] }
    }
    if (body.archived === true || body.archived === false) next = { ...next, archived: body.archived }
    if (body.keepSpec === true && staleAfterDesign(next)) next = { ...next, specSyncedAt: at }
    if (typeof body.stage === 'string') {
      if (!canOpenStage(next, body.stage)) throw new HttpError(400, 'That stage opens once the work is split into parts')
      next = { ...next, stage: body.stage }
    }
    if (body.auditAnswer !== undefined) next = answerAudit(next, body.auditAnswer)
    if (body.closeTick && typeof body.closeTick === 'object') {
      const tick = body.closeTick as Record<string, unknown>
      if (typeof tick.id === 'string' && /^(flag|repair):[A-Za-z0-9_-]{1,80}$/.test(tick.id)) {
        const others = (next.closeTicks ?? []).filter((id) => id !== tick.id)
        next = { ...next, closeTicks: tick.on === true ? [...others, tick.id] : others }
      }
    }
    const scope = DECISION_SCOPES.find((candidate) => candidate === body.scope) ?? 'clarify'
    if (body.answer && typeof body.answer === 'object') next = withAnswer(next, scope, body.answer as Record<string, unknown>, at)
    if (body.acceptRecommended === true) next = withDecisions(next, scope, acceptRecommended(decisionsOf(next, scope), at))
    if (body.ticketDraft && typeof body.ticketDraft === 'object') {
      const draft = body.ticketDraft as Record<string, unknown>
      if (typeof draft.title === 'string' && typeof draft.description === 'string') next = { ...next, ticketDraft: { title: draft.title.slice(0, 200), description: draft.description.slice(0, 20_000) } }
    }
    if (body.alertReply !== undefined && next.alert && typeof body.alertReply === 'string') next = { ...next, alert: { ...next.alert, reply: body.alertReply.slice(0, 2000) } }
    return next
  })
  if (typeof body.addLink === 'string') void readAddedDesign(item).catch((error: unknown) => console.error(`[pr-review] ${id}: the added design could not be read`, error))
  return viewOf(item)
}

// A guided feature reads a design link you add before it plans on: the read then reads the ticket again with the boards.
const readAddedDesign = async (item: WorkItem): Promise<void> => {
  const idle = currentRun(runKey(item.id, false))?.status !== 'running' && currentRun(runKey(item.id, true))?.status !== 'running'
  if (item.kind !== 'ticket' || !item.guided || item.archived || item.launch || unreadDesign(item).length === 0 || !idle || !(await teamName())) return
  await runStep(item.id, { step: 'design' })
}

const withAnswer = (item: WorkItem, scope: DecisionScope, raw: Record<string, unknown>, at: string): WorkItem => {
  try {
    return withDecisions(item, scope, answerDecision(decisionsOf(item, scope), raw, at))
  } catch (error) {
    if (error instanceof DecisionError) throw new HttpError(400, error.message)
    throw error
  }
}

export const addWorkFile = async (id: string, body: Record<string, unknown>): Promise<WorkView> => {
  requireId(id)
  const name = safeFileName(String(body.name ?? ''))
  if (!name) throw new HttpError(400, 'That file name cannot be used')
  const data = typeof body.data === 'string' ? Buffer.from(body.data, 'base64') : null
  if (!data || data.length === 0) throw new HttpError(400, 'The file is empty')
  if (data.length > MAX_FILE_BYTES) throw new HttpError(413, `Files can be at most ${MAX_FILE_BYTES / 1024 / 1024} MB`)
  const type = typeof body.type === 'string' ? body.type.slice(0, 100) : ''
  const before = await requireItem(id)
  if (before.files.length >= MAX_FILES && !before.files.some((file) => file.name === name)) throw new HttpError(400, `At most ${MAX_FILES} files`)
  await mkdir(filesDir(id), { recursive: true })
  await writeFile(path.join(filesDir(id), name), data)
  const at = new Date().toISOString()
  const item = await change(id, (current) => ({ ...current, files: [...current.files.filter((file) => file.name !== name), { name, size: data.length, type, addedAt: at, sentAt: null }] }))
  return viewOf(item)
}

export const readWorkFile = async (id: string, name: string, folder: 'files' | 'design'): Promise<{ type: string; data: Buffer }> => {
  requireId(id)
  const safe = safeFileName(name)
  if (!safe || safe !== name) throw new HttpError(400, 'Unknown file')
  const dir = folder === 'files' ? filesDir(id) : designDir(id)
  const data = await readFile(path.join(dir, safe)).catch(() => null)
  if (!data) throw new HttpError(404, 'File not found')
  const lower = safe.toLowerCase()
  const type = lower.endsWith('.png')
    ? 'image/png'
    : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
      ? 'image/jpeg'
      : lower.endsWith('.gif')
        ? 'image/gif'
        : lower.endsWith('.webp')
          ? 'image/webp'
          : lower.endsWith('.html')
            ? 'text/html; charset=utf-8'
            : lower.endsWith('.pdf')
              ? 'application/pdf'
              : 'text/plain; charset=utf-8'
  return { type, data }
}

const WORKTREE_SCRIPT = String.raw`${COMMON}
const root = roots.find(matchesRepo)
if (!root) { finish({ error: 'The code of ' + INPUT.repo + ' is not on this machine' }); process.exit(0) }
const target = path.join(home, 'pr-review-work', INPUT.id)
if (fs.existsSync(target)) { finish({ path: target, root }); process.exit(0) }
fs.mkdirSync(path.dirname(target), { recursive: true })
const run = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
try { run('fetch', 'origin', 'master') } catch (error) {}
const exists = git(root, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + INPUT.branch) !== null
try {
  if (exists) run('worktree', 'add', target, INPUT.branch)
  else run('worktree', 'add', '-b', INPUT.branch, target, 'origin/master')
  finish({ path: target, root })
} catch (error) { finish({ error: String(error.stderr || error.message).slice(0, 400) }) }
`

const PUT_FILES_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const dir = path.join(os.homedir(), ${JSON.stringify(REMOTE_WORK)}, INPUT.id, INPUT.folder === 'design' ? 'design' : 'files')
fs.mkdirSync(dir, { recursive: true })
for (const file of INPUT.files) fs.writeFileSync(path.join(dir, path.basename(file.name)), Buffer.from(file.data, 'base64'))
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ dir }))
`

const GET_FILES_SCRIPT = String.raw`
const fs = require('fs'), path = require('path'), os = require('os')
const dir = path.join(os.homedir(), ${JSON.stringify(REMOTE_WORK)}, INPUT.id, INPUT.folder)
const files = []
for (const name of INPUT.names) {
  const file = path.join(dir, path.basename(name))
  try { const stat = fs.statSync(file); if (stat.size <= 2000000) files.push({ name: path.basename(name), data: fs.readFileSync(file).toString('base64') }) } catch {}
}
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ files }))
`

const READ_SPEC_SCRIPT = String.raw`
const fs = require('fs'), path = require('path')
const dir = path.join(INPUT.worktree, INPUT.specDir)
const read = (name) => { try { return fs.readFileSync(path.join(dir, name), 'utf8').slice(0, 120000) } catch { return '' } }
process.stdout.write('\n@@RESULT@@' + JSON.stringify({ spec: read('spec.md'), plan: read('plan.md'), tasks: read('tasks.md'), split: read('work-split.md') }))
`

export const REMOTE_SCRIPTS = { worktree: () => WORKTREE_SCRIPT, putFiles: () => PUT_FILES_SCRIPT, getFiles: () => GET_FILES_SCRIPT, readSpec: () => READ_SPEC_SCRIPT, herdr: () => HERDR_SCRIPT, answer: () => ANSWER_SCRIPT }

const remoteDir = (id: string, folder: 'files' | 'design') => `~/${REMOTE_WORK}/${id}/${folder}`

const ideaPath = (id: string) => `${remoteDir(id, 'files')}/idea.md`

const pullIdeaDoc = async (id: string): Promise<string | null> => {
  const machine = await machineById((await requireItem(id)).machine)
  if (!machine) return null
  const { files } = await runRemoteNode<{ files: { name: string; data: string }[] }>(GET_FILES_SCRIPT, { id, folder: 'files', names: ['idea.md'] }, machine.host)
  const doc = files[0] ? Buffer.from(files[0].data, 'base64').toString('utf8').slice(0, 100_000) : ''
  return doc.trim() ? doc : null
}

const ensureWorktree = async (item: WorkItem, machine: Machine): Promise<string> => {
  if (item.worktree) return item.worktree
  const branch = branchFor(item)
  const result = await runRemoteNode<{ path?: string; error?: string }>(WORKTREE_SCRIPT, { repo: REPO, id: item.id, branch }, machine.host, 300_000)
  if (!result.path) throw new HttpError(502, `Could not make a folder for the code on ${machine.name}: ${result.error ?? 'no answer'}`)
  await change(item.id, (current) => ({ ...current, worktree: result.path ?? null, branch }))
  return result.path
}

const pushFiles = async (item: WorkItem, machine: Machine) => {
  const unsent = item.files.filter((file) => file.sentAt === null)
  if (unsent.length === 0) return
  const files = await Promise.all(unsent.map(async (file) => ({ name: file.name, data: (await readFile(path.join(filesDir(item.id), file.name))).toString('base64') })))
  await runRemoteNode(PUT_FILES_SCRIPT, { id: item.id, files }, machine.host)
}

const pullDesign = async (id: string, machine: Machine, names: string[]) => {
  const safe = names.map((name) => safeFileName(name)).filter((name): name is string => name !== null)
  if (safe.length === 0) return
  const { files } = await runRemoteNode<{ files: { name: string; data: string }[] }>(GET_FILES_SCRIPT, { id, folder: 'design', names: safe }, machine.host)
  await mkdir(designDir(id), { recursive: true })
  await Promise.all(files.map((file) => writeFile(path.join(designDir(id), safeFileName(file.name) ?? 'board.html'), Buffer.from(file.data, 'base64'))))
  const main = await machineById((await requireItem(id)).machine)
  if (main && main.host !== machine.host) await runRemoteNode(PUT_FILES_SCRIPT, { id, folder: 'design', files }, main.host)
}

export const readSpecFiles = async (item: WorkItem): Promise<{ spec: string; plan: string; tasks: string; split: string }> => {
  if (!item.worktree || !item.specDir) return { spec: '', plan: '', tasks: '', split: '' }
  const machine = await machineById(item.machine)
  if (!machine) return { spec: '', plan: '', tasks: '', split: '' }
  return runRemoteNode(READ_SPEC_SCRIPT, { worktree: item.worktree, specDir: item.specDir }, machine.host)
}

export const loadWorkSpec = async (id: string) => readSpecFiles(await requireItem(requireId(id)))

// The files as they are now tell which part of a review went stale.
export const withFreshPrints = async (item: WorkItem): Promise<WorkItem> => {
  if (!['approved', 'reviewing'].includes(planReview(item).state)) return item
  const files = await readSpecFiles(item)
  return change(item.id, (current) => refreshedPrints(current, files, new Date().toISOString()))
}

export const loadAgents = async (id: string): Promise<{ agents: { name: string; state: string; machine: string }[] }> => {
  const item = await requireItem(requireId(id))
  const sessions = item.sessions ?? []
  if (!item.launch && sessions.length === 0) return { agents: [] }
  const machineIds = [...new Set([item.machine, ...sessions.filter((session) => !session.error).map((session) => session.machine)])]
  const names = new Set(sessions.map((session) => session.name))
  const prefix = `${(item.ticket ?? 'work').toLowerCase()}-`
  const lists = await Promise.all(
    machineIds.map(async (machineId) => {
      const machine = await machineById(machineId)
      if (!machine) return []
      const { agents } = await runRemoteNode<{ agents: Record<string, unknown>[] }>(HERDR_SCRIPT, {}, machine.host, 30_000).catch(() => ({ agents: [] as Record<string, unknown>[] }))
      return agents
        .map((agent) => ({ name: String(agent.name ?? agent.label ?? ''), state: String(agent.agent_status ?? agent.state ?? agent.status ?? 'unknown'), machine: machine.name }))
        .filter((agent) => agent.name.startsWith(prefix) || names.has(agent.name))
    }),
  )
  return { agents: lists.flat() }
}

interface WorkFollowUp {
  work: { id: string; step: StepName; team: boolean; payload?: Record<string, unknown> }
}

export const isWorkFollowUp = (value: unknown): value is WorkFollowUp => {
  const work = (value as WorkFollowUp | null)?.work
  return typeof work === 'object' && work !== null && typeof work.id === 'string' && WORK_ID.test(work.id) && typeof work.step === 'string' && typeof work.team === 'boolean'
}


const NEXT_STAGE: Partial<Record<StepName, string>> = {
  specify: 'clarify',
  plan: 'plan',
  split: 'split',
  launch: 'build',
  'idea-ticket': 'ticket',
  investigate: 'assess',
  fix: 'test',
}

export const applyResult = (item: WorkItem, step: StepName, status: 'done' | 'error', result: string, payload: Record<string, unknown> | undefined, at: string): WorkItem => {
  const noBoards = step === 'design' && status === 'done' && parseDesign(result) === null
  const failed = status === 'error' || noBoards
  const shown = status === 'error' ? result || 'Claude stopped without an answer.' : withoutTitleLine(answerText(result)) || (noBoards ? 'Claude read no board of the design.' : 'Done.')
  const named = item.title.trim() ? null : titleFromAnswer(result)
  let next: WorkItem = {
    ...item,
    ...(named ? { title: named } : {}),
    step: item.step ? { ...item.step, status: failed ? 'error' : status, finishedAt: at, error: failed ? shown.slice(0, 600) : null } : null,
    messages: [...item.messages, { role: 'claude', text: shown, at, step, failed: failed || undefined }],
  }
  if (failed) return next
  if (NEXT_STAGE[step] && !(step === 'idea-ticket' && next.kind !== 'idea')) next = { ...next, stage: NEXT_STAGE[step] }
  if (step === 'design') next = { ...next, design: parseDesign(result) ?? [], designReadAt: at }
  if (step === 'ask' && payload?.syncSpec === true) next = { ...next, specSyncedAt: at }
  if (step === 'understand') next = { ...next, understand: parseUnderstand(result) ?? next.understand }
  if (step === 'specify') {
    const questions = parseQuestions(result)
    next = { ...next, specDir: parseSpecDir(result) ?? next.specDir, questions: questions ?? next.questions, stage: questions && questions.length === 0 ? 'plan' : 'clarify' }
  }
  if (step === 'clarify') {
    const found = parseQuestions(result)
    if (found) {
      next = { ...withDecisions(next, 'clarify', replaceDecisions(decisionsOf(next, 'clarify'), found)), stage: found.length === 0 ? 'plan' : 'clarify' }
    }
  }
  if (step === 'answer') {
    const remaining = parseQuestions(result) ?? []
    next = { ...next, answers: next.answers.map((answer) => (answer.sentAt === null ? { ...answer, sentAt: at } : answer)), questions: [...next.questions, ...remaining.filter((question) => !next.questions.some((known) => known.id === question.id))] }
    const open = next.questions.filter((question) => !next.answers.some((answer) => answer.id === question.id))
    if (open.length === 0) next = { ...next, stage: 'plan' }
  }
  if (step === 'plan') next = { ...next, audits: parseAudits(result), planDecisions: { questions: parseQuestions(result, 'decisions') ?? [], answers: [] }, demoCheckAdvice: parseDemoCheckAdvice(result) ?? next.demoCheckAdvice ?? null }
  if (step === 'split') next = { ...next, audits: withSplitAudits(next.audits, parseAudits(result)), slices: parseSlices(result) ?? next.slices }
  if (step === 'ask' && next.kind === 'ticket') next = { ...next, slices: parseSlices(result) ?? next.slices }
  if (step === 'launch') {
    const mode = launchModeOf(payload?.mode)
    const told = (payload?.slices as string[] | undefined) ?? []
    // A slice the lead held back is not started, so the app can start it when a slot frees up.
    const said = startedIn(result)?.filter((id) => told.includes(id))
    const started = mode === 'herdr' ? (said && said.length > 0 ? said : told) : (said ?? [])
    next = { ...next, launch: { goal: next.launch?.goal, mode, parallel: atOnceOf(payload?.parallel, next.launch?.parallel ?? 'fit'), started: [...new Set([...(next.launch?.started ?? []), ...started])], at, ...(mode === 'stacked' && payload?.spread === true ? { spread: true } : {}) } }
  }
  if (step === 'ask' && next.kind === 'idea') {
    const idea = parseIdea(result)
    const found = parseQuestions(result)
    if (idea) next = { ...next, idea }
    if (found) next = { ...next, ideaDecisions: replaceDecisions(next.ideaDecisions, found) }
    if (idea || found) next = { ...next, stage: next.stage === 'explore' ? 'decide' : next.stage }
  }
  if (step === 'idea-decide') next = { ...next, ideaDecisions: { questions: parseQuestions(result) ?? [], answers: [] } }
  if (step === 'idea-ticket') next = { ...next, ticketDraft: parseTicketDraft(result) ?? next.ticketDraft }
  if (step === 'create-ticket') {
    const ticket = parseCreatedTicket(result)
    const link = { url: `https://linear.app/sayanchor/issue/${ticket}`, kind: 'linear' as const, addedAt: at, sentAt: at }
    if (ticket && next.kind === 'idea') next = { ...next, kind: 'ticket', ticket, stage: 'understand', links: [...next.links, link] }
    else if (ticket) next = { ...next, ticket, links: [...next.links, link] }
  }
  if (step === 'investigate' || (step === 'ask' && (next.kind === 'alert' || next.alert !== null))) next = { ...next, alert: parseAlert(result) ?? next.alert }
  if (step === 'fix') next = { ...next, fix: parseFix(result) ?? next.fix }
  if (step === 'reply') next = { ...next, replySentAt: at }
  if (step === 'resolve-reply') {
    const reply = parseJobResult(result)?.reply
    if (typeof reply === 'string' && reply.trim() && next.alert) next = { ...next, alert: { ...next.alert, reply: reply.trim().slice(0, 2000) }, replySentAt: null, stage: 'close' }
  }
  if (step === 'close') {
    const parsed = parseJobResult(result)
    const canceled = Array.isArray(parsed?.canceled) ? parsed.canceled.filter((ticket): ticket is string => typeof ticket === 'string') : []
    next = { ...next, closed: { at, x: status === 'done' && typeof parsed?.x === 'string' ? parsed.x : 'failed', canceled, note: typeof parsed?.note === 'string' ? parsed.note.slice(0, 300) : status === 'done' ? '' : result.slice(0, 300) } }
  }
  if (step === 'check') next = { ...next, check: parseCheck(result, at) }
  if (step === 'task-plan' && status === 'done') {
    const planned = parseTaskPlan(result)
    if (planned) next = { ...next, stage: 'plan', task: { ...planned, approvedAt: null, reached: {}, report: null } }
  }
  if (step === 'ask' && next.kind === 'task' && next.task) {
    const before = next.task
    const task = afterTaskChat(before, result, taskStartedAt(next), at)
    const answered = task.report !== before.report ? task.report : null
    next = { ...next, stage: answered ? (answered.status === 'done' ? 'review' : 'work') : before.approvedAt === null && task.approvedAt !== null ? 'work' : next.stage, task }
  }
  if (step === 'task-run' && next.task) {
    const report = parseTaskReport(result)
    next = { ...next, stage: report?.status === 'done' ? 'review' : 'work', task: { ...next.task, report: report ?? (status === 'done' ? null : { status: 'blocked', summary: result.slice(0, 600), waitingFor: '', tested: '', logs: '', prUrl: null, ticket: null }) } }
  }
  return next
}

const buildOrder = (item: WorkItem): string[] => (item.launch?.mode === 'stacked' ? stackOrder(item.slices, []) : item.slices).map((slice) => slice.id)

const keepBuilding = async (item: WorkItem, result: string, progressed: boolean) => {
  const goal = item.launch?.goal
  if (!goal?.active || !item.launch) return
  const marks = item.buildMarks ?? {}
  const order = buildOrder(item)
  const done = order.filter((id) => marks[id]?.state === 'done')
  const blocked = blockedIn(result) || order.map((id) => (marks[id]?.state === 'blocked' ? `${id}: ${marks[id].note || 'blocked'}` : '')).find(Boolean) || ''
  const inSessions = item.launch.spread ? [...Object.keys(sliceSessions(order, item.sessions ?? [], item.ticket)), ...order.filter((id) => waitsUnder(item.waiting, id))] : []
  const next = nextGoal(goal, { order, done, blocked, progressed, inSessions })
  const finished = !next.continueWith && !next.goal.stopped && !next.goal.waiting
  await change(item.id, (current) => (current.launch ? { ...current, stage: finished && current.stage === 'build' ? 'review' : current.stage, launch: { ...current.launch, goal: next.goal } } : current))
  if (next.goal.waiting) {
    console.log(`[pr-review] build goal of ${item.id}: waiting for the sessions building ${next.goal.waiting.join(', ')}`)
    return
  }
  if (!next.continueWith) {
    console.log(`[pr-review] build goal of ${item.id} ended: ${next.goal.stopped ?? 'every slice is done'}`)
    return
  }
  console.log(`[pr-review] build goal of ${item.id}: run ${next.goal.runs}, continuing with ${next.continueWith.join(', ')}`)
  await runStep(item.id, { step: 'launch', mode: item.launch.mode, parallel: item.launch.parallel, spread: item.launch.spread === true, slices: next.continueWith, auto: true }).catch(async (error: unknown) => {
    console.error('[pr-review] the build could not go on', error)
    const why = `Stopped: the next run could not start (${error instanceof Error ? error.message : String(error)}).`
    await change(item.id, (current) => (current.launch?.goal ? { ...current, launch: { ...current.launch, goal: { ...current.launch.goal, active: false, stopped: why } } } : current))
  })
}

let waking = false

export const wakeWaitingBuilds = async (): Promise<void> => {
  if (waking) return
  waking = true
  try {
    await wakeEach()
  } finally {
    waking = false
  }
}

const wakeEach = async (): Promise<void> => {
  const names = await readdir(WORK_DIR).catch(() => [] as string[])
  for (const name of names.filter((file) => file.endsWith('.json'))) {
    const item = await readItem(name.slice(0, -5)).catch(() => null)
    const waiting = item?.launch?.goal?.active ? (item.launch.goal.waiting ?? []) : []
    if (!item || waiting.length === 0 || currentRun(runKey(item.id, false))?.status === 'running') continue
    const sessions = sliceSessions(waiting, item.sessions ?? [], item.ticket)
    const found = await Promise.all(Object.entries(sessions).map(async ([slice, session]) => [slice, await branchPr(session.branch).catch(() => null)] as const))
    const opened = Object.fromEntries(found.flatMap(([slice, pr]) => (pr ? [[slice, { state: 'done' as const, pr, note: 'Claude opened its draft pull request' }]] : [])))
    if (Object.keys(opened).length === 0) continue
    console.log(`[pr-review] build of ${item.id}: sessions opened pull requests for ${Object.keys(opened).join(', ')}; starting the lead again`)
    const saved = await change(item.id, (current) => ({ ...current, buildMarks: mergeMarks(current.buildMarks ?? {}, opened) }))
    await keepBuilding(saved, '', true)
  }
}

// The line for a place reads the projects, whose files read this one: it comes in from `waitingSessions.ts`.
interface SessionLine {
  request: (id: string, requests: readonly SessionRequest[]) => Promise<number>
  isLow: (item: WorkItem) => Promise<boolean>
}
let sessionLine: SessionLine | null = null
export const setSessionLine = (line: SessionLine) => {
  sessionLine = line
}

const lineFactsOf = async (item: WorkItem) => ({ waiting: item.waiting ?? [], low: (await sessionLine?.isLow(item)) ?? false, now: Date.now() })

export const sessionsPromptFor = async (id: string, here: string, full: boolean): Promise<string> => {
  const item = await readItem(id)
  return machinesPrompt(item?.sessions ?? [], here, item ? await lineFactsOf(item) : { waiting: [], low: false, now: Date.now() }, full)
}

export const copyBoards = async (id: string, host: string): Promise<void> => {
  const files = await designFiles(id)
  if (files.length > 0) await runRemoteNode(PUT_FILES_SCRIPT, { id, folder: 'design', files }, host)
}

// How many of them opened or wait for a place.
export const openRequestedSessions = async (id: string, texts: readonly string[]): Promise<number> => {
  if (!sessionLine) throw new Error('nothing opens sessions yet')
  return sessionLine.request(id, sessionRequests(texts))
}

// A session that waited did not open: a build that only waited for its sessions looks again at what is left.
export const goOnWithout = async (id: string): Promise<void> => {
  const item = await requireItem(id)
  if ((item.launch?.goal?.waiting ?? []).length > 0 && currentRun(runKey(id, false))?.status !== 'running') await keepBuilding(item, '', false)
}

// An item started on the new page goes from reading to its slices by itself, and stops wherever it needs an answer.
const goOn = async (id: string): Promise<void> => {
  const item = await readItem(id)
  const step = item?.guided && !item.archived && currentRun(runKey(id, false))?.status !== 'running' ? nextStepOf(item) : null
  // The same step twice means it did not bring what the next one needs.
  if (!item || !step || item.step?.name === step) return
  await runStep(id, { step }).catch((error: unknown) => console.error(`[pr-review] ${id} could not go on with ${step}`, error))
}

export const afterWork =
  ({ work }: WorkFollowUp): OnFinish =>
  (status, result, run) => {
    void (async () => {
      const at = new Date().toISOString()
      let progressed = (run?.events ?? []).filter((event) => event.t === 'tool').length >= PROGRESS_TOOL_CALLS
      if (work.step === 'launch' || work.step === 'ask') {
        const doneMarks = Object.fromEntries(doneIn(result).map((id) => [id, { state: 'done' as const, pr: null, note: '' }]))
        const marks = mergeMarks(sliceMarks([...(run?.events ?? []).filter((event) => event.t === 'text').map((event) => event.text), result]), doneMarks)
        if (Object.keys(marks).length > 0)
          await change(work.id, (item) => {
            const buildMarks = mergeMarks(item.buildMarks ?? {}, marks)
            progressed ||= JSON.stringify(buildMarks) !== JSON.stringify(item.buildMarks ?? {})
            return { ...item, buildMarks }
          })
      }
      if (work.step === 'task-run' || work.step === 'ask') {
        const reached = reachedSteps([...(run?.events ?? []).filter((event) => event.t === 'text').map((event) => event.text), result])
        await change(work.id, (item) => (item.task ? { ...item, task: { ...item.task, reached: { ...item.task.reached, ...reached } } } : item))
      }
      if (work.step === 'design' && status === 'done') {
        const boards = parseDesign(result) ?? []
        const reader = await readerOf(work.id, work.payload)
        if (reader) await pullDesign(work.id, reader, boards.map((board) => board.file ?? '').filter(Boolean)).catch((error: unknown) => console.error('[pr-review] design boards could not be copied', error))
      }
      const said = status === 'done' || work.team ? result : await withVpnReason(await machineById((await readItem(work.id))?.machine ?? ''), result)
      const saved = await change(work.id, (item) => applyResult(item, work.step, status, said, work.payload, at))
      if (!work.team && status === 'done' && work.step !== 'launch') await withFreshPrints(saved).catch((error: unknown) => console.error('[pr-review] the plan files could not be read', error))
      if (work.step === 'close') await noteMovesOf(runKey(work.id, false)).catch((error: unknown) => console.error('[pr-review] the moved tickets could not be noted', error))
      const opened = work.team ? 0 : await openRequestedSessions(work.id, [...(run?.events ?? []).filter((event) => event.t === 'text').map((event) => event.text), result]).catch((error: unknown) => (console.error('[pr-review] sessions could not be opened', error), 0))
      progressed ||= opened > 0
      if (!work.team && work.payload?.afterDesign !== true && status === 'done' && designAsked([...(run?.events ?? []).filter((event) => event.t === 'text').map((event) => event.text), result])) await readDesignForLead(work.id)
      const latest = (await readItem(work.id)) ?? saved
      if (work.step === 'launch' && !(saved.launch?.goal?.active && (await drainQueue(work.id, true)))) await keepBuilding(latest, result, progressed)
      if (work.step === 'ask' && work.payload?.thenBuild === true) await keepBuilding(latest, result, true)
      if (status === 'done' && (work.step === 'idea-decide' || (work.step === 'ask' && saved.kind === 'idea'))) {
        const doc = await pullIdeaDoc(work.id).catch((error: unknown) => (console.error('[pr-review] the idea document could not be read', error), null))
        if (doc) await change(work.id, (item) => ({ ...item, ideaDoc: doc, stage: item.stage === 'explore' ? 'decide' : item.stage }))
      }
      if (work.step === 'fix' && status === 'done' && saved.fix?.pr) await adoptFixTicket(saved.id).catch((error: unknown) => console.error('[pr-review] the fix ticket could not be added as a project', error))
      if (work.step === 'design' && shouldReadElsewhere(status, result) && (await readElsewhere(saved, work.payload ?? {}))) return
      const afterRead = work.step === 'design' ? afterDesignRead(saved, work.payload ?? {}, status === 'done' && parseDesign(result) !== null) : null
      if (afterRead) await runStep(saved.id, afterRead).catch((error: unknown) => console.error('[pr-review] could not go on after reading the design', error))
      if (work.step === 'task-plan' && work.payload?.thenRun === true && status === 'done' && saved.task && saved.task.plan.length > 0) await runStep(saved.id, { step: 'task-run' }).catch((error: unknown) => console.error('[pr-review] could not start the task', error))
      if (!(await drainQueue(work.id)) && status === 'done' && !work.team) await goOn(work.id)
    })().catch((error: unknown) => console.error('[pr-review] a work step result could not be saved', error))
  }

const teamName = async (): Promise<string | null> => (await allMachines()).find((machine) => machine.account === 'team')?.name ?? null

const readDesignForLead = async (id: string): Promise<void> => {
  const team = await teamName()
  if (!team || canvasLinks(await requireItem(id)).length === 0) return
  await runStep(id, leadDesignRead(remoteDir(id, 'design'))).catch((error: unknown) => console.error(`[pr-review] ${id}: the design the lead asked for could not be read`, error))
}

const teamReader = async (item: WorkItem, step: 'design' | 'check'): Promise<Machine> => {
  const known = readerFirst(item, await allMachines())
  return known ? (await usableMachine(known)).machine : (await machineFor(step, item.ticket)).machine
}

// The boards are on the machine that read them, which may be another one than a read would start on now.
const readerOf = async (id: string, payload: Record<string, unknown> | undefined): Promise<Machine | null> => {
  const last = triedReaders(payload).at(-1)
  if (last) return machineById(last)
  const item = await readItem(id)
  return item && teamReader(item, 'design')
}

// Each machine may be signed in to another claude.ai account, so a link one cannot open may open on the next.
const readElsewhere = async (item: WorkItem, payload: Record<string, unknown>): Promise<boolean> => {
  const tried = triedReaders(payload)
  for (const machine of nextReaders(await allMachines(), item.machine, tried)) {
    tried.push(machine.id)
    const started = await runStep(item.id, { ...payload, step: 'design', readOn: machine.id, tried }).then(
      () => true,
      (error: unknown) => (console.error(`[pr-review] ${item.id}: the design could not be read on ${machine.name}`, error), false),
    )
    if (started) return true
  }
  await change(item.id, (current) => ({ ...current, designOn: undefined, teamSessionId: null, teamStarted: false }))
  return false
}

const canvasLinks = (item: WorkItem) => item.links.filter((link) => link.kind === 'canvas').map((link) => link.url)
const slackLinks = (item: WorkItem) => item.links.filter((link) => link.kind === 'slack').map((link) => link.url)

const ALLOWED_STEPS: Record<WorkKind, StepName[]> = {
  ticket: ['design', 'understand', 'ask', 'specify', 'clarify', 'answer', 'plan', 'split', 'launch', 'check'],
  idea: ['design', 'ask', 'idea-decide', 'idea-ticket', 'create-ticket'],
  alert: ['investigate', 'ask', 'fix', 'reply', 'resolve-reply', 'idea-ticket', 'create-ticket', 'close'],
  task: ['design', 'ask', 'task-plan', 'task-run'],
}

const TEAM_STEPS = new Set<StepName>(['design', 'check'])

const launchWithGoal = (item: WorkItem, payload: Record<string, unknown>, auto: boolean, at: string): WorkItem['launch'] => {
  const mode = launchModeOf(payload.mode)
  const base = item.launch ?? { mode, parallel: atOnceOf(payload.parallel), started: [], at }
  if (mode === 'herdr') return base
  const goal: BuildGoal = auto && base.goal ? base.goal : startGoal()
  return { ...base, mode, goal }
}

export const runStep = async (id: string, body: Record<string, unknown>): Promise<WorkView> => {
  requireId(id)
  const step = body.step as StepName
  const item = await requireItem(id)
  if (!ALLOWED_STEPS[item.kind].includes(step)) throw new HttpError(400, `${STEP_LABEL[step] ?? 'That step'} is not a step of this ${item.kind}`)
  const blocked = step === 'launch' && body.auto !== true ? (buildBlock(item) ?? planBlock(await withFreshPrints(item))) : null
  if (blocked) throw new HttpError(409, blocked)
  if (body.designTried !== true && readsLinkFirst(item, step, (await allMachines()).some((machine) => machine.account === 'team'))) return runStep(id, { step: 'design', then: body, ...(body.guided === true ? { guided: true } : {}) })
  const team = TEAM_STEPS.has(step) && item.kind !== 'alert'
  const key = runKey(id, team)
  if (currentRun(key)?.status === 'running' && step === 'ask' && body.queue === true && !team) {
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 20_000) : ''
    if (!text) throw new HttpError(400, 'Write a message first')
    await queueMessage(id, text, 'work')
    return viewOf(await requireItem(id))
  }
  if (currentRun(key)?.status === 'running') throw new HttpError(409, 'Claude is already working on this. Wait for the answer or press Stop.')
  const readOn = step === 'design' && typeof body.readOn === 'string' ? body.readOn : null
  const machine = readOn ? await machineById(readOn) : team ? await teamReader(item, step === 'check' ? 'check' : 'design') : await machineById(item.machine)
  if (!machine) throw new HttpError(409, `The machine ${item.machine} is no longer in Settings → Connections`)
  const at = new Date().toISOString()
  const payload: Record<string, unknown> = step === 'task-plan' && body.thenRun === true ? { thenRun: true } : step === 'ask' && body.thenBuild === true ? { thenBuild: true } : {}
  if (step === 'ask' && body.afterDesign === true) payload.afterDesign = true
  const stale = step === 'ask' && body.syncSpec === true ? staleAfterDesign(item) : null
  if (stale) payload.syncSpec = true
  let prompt: string
  let shown: string = step === 'task-run' && typeof body.approve === 'string' && body.approve.trim() ? `Yes: ${body.approve.trim().slice(0, 600)}` : STEP_LABEL[step]
  let cwd: string
  let sessionId: string
  let resume: boolean
  if (team) {
    const links = canvasLinks(item)
    if (links.length === 0) throw new HttpError(400, 'Add the link of the design first')
    const root = await runRemoteNode<{ path?: string; root?: string; error?: string }>(String.raw`${COMMON}
finish({ root: roots.find(matchesRepo) || null })`, { repo: REPO }, machine.host)
    if (!root.root) throw new HttpError(409, `The code of ${REPO} is not on ${machine.name}, so Claude cannot work there`)
    cwd = root.root
    const sameReader = (item.designOn ?? (await teamMachine())?.id ?? machine.id) === machine.id
    sessionId = (sameReader ? item.teamSessionId : null) ?? randomUUID()
    resume = sameReader && item.teamStarted
    if (step === 'design') {
      prompt = designPrompt(links, `${remoteDir(id, 'design')}`)
      payload.thenUnderstand = body.thenUnderstand === true
      payload.tried = [...new Set([...triedReaders(body), machine.id])]
      if (readOn) shown = `${STEP_LABEL[step]} on ${machine.name}`
      if (body.then && typeof body.then === 'object') payload.then = body.then
    } else {
      const { spec } = await readSpecFiles(item)
      if (!spec) throw new HttpError(409, 'There is no spec yet to compare')
      prompt = checkPrompt(links, spec, slackLinks(item))
    }
  } else {
    cwd = await ensureWorktree(item, machine)
    await pushFiles(item, machine)
    const fresh = await requireItem(id)
    const context = unsentContext(fresh, remoteDir(id, 'files'))
    const intro = fresh.started ? context : [workIntro(fresh, remoteDir(id, 'files'), cwd), fresh.freshLead ? takeoverPrompt(fresh.ticket, fresh.specDir, await decided(fresh)) : '', redoPrompt(fresh)].filter(Boolean).join('\n\n')
    sessionId = fresh.sessionId ?? randomUUID()
    resume = fresh.started
    if (step === 'ask') {
      const text = stale && fresh.specDir ? syncSpecText(stale, fresh.specDir) : typeof body.text === 'string' ? body.text.trim().slice(0, 20_000) : ''
      if (!text) throw new HttpError(400, body.syncSpec === true ? 'The spec is up to date with the design already' : 'Write a message first')
      shown = text
      prompt = askPrompt(text, intro, fresh.kind === 'idea' ? ideaPath(id) : null, fresh.kind === 'alert' || fresh.alert !== null, fresh.kind === 'task' && fresh.task ? (fresh.task.approvedAt !== null ? true : hasOldPlan(fresh) ? 'old-plan' : 'plan') : false, fresh.kind === 'ticket' && fresh.slices.length > 0)
    } else {
      const access = step === 'investigate' ? accessText(await checkAccess(machine)) : ''
      const stepped = withStepContext(await promptFor(fresh, step, body, payload, access), shown, body.context)
      shown = step === 'launch' && body.auto === true ? `Claude stopped before every part was built. Go on: ${((payload.slices as string[] | undefined) ?? []).join(' → ')}` : stepped.shown
      prompt = [intro, fresh.kind === 'ticket' ? withFeatureNotes(step, stepped.prompt) : stepped.prompt].filter(Boolean).join('\n\n')
    }
    if (fresh.kind === 'ticket' || fresh.kind === 'task') prompt = [prompt, await machinesPrompt(fresh.sessions ?? [], machine.name, await lineFactsOf(fresh))].join('\n\n')
    if (fresh.kind !== 'alert') prompt = [prompt, designRule(fresh, await teamName(), remoteDir(id, 'design'))].filter(Boolean).join('\n\n')
  }
  await change(id, (current) => {
    const sent = team ? current : markContextSent(current, at)
    const task = step === 'task-run' && sent.task ? { ...sent.task, approvedAt: sent.task.approvedAt ?? at, report: null } : sent.task
    return {
      ...sent,
      task,
      stage: step === 'task-run' ? 'work' : sent.stage,
      ...(step === 'launch' && !team ? { launch: launchWithGoal(sent, payload, body.auto === true, at) } : {}),
      ...(team ? { teamSessionId: sessionId, teamStarted: resume, designOn: machine.id } : { sessionId }),
      ...(body.guided === true ? { guided: true } : {}),
      step: { name: step, status: 'running', startedAt: at, finishedAt: null, error: null },
      messages: [...sent.messages, { role: 'me', text: shown, at, step }],
    }
  })
  const followUp: WorkFollowUp = { work: { id, step, team, payload } }
  const onFinish = afterWork(followUp)
  if (step === 'close') await rememberStates(key, ticketsOfWork(await requireItem(id))).catch((error: unknown) => console.error('[pr-review] the ticket states before closing could not be read', error))
  startRun(
    key,
    { kind: `work:${step}`, prompt, path: cwd, sessionId, resume, host: machine.host },
    (status, result, run) => {
      void change(id, (current) => (team ? { ...current, teamStarted: current.teamStarted || status === 'done' } : { ...current, started: current.started || status === 'done', freshLead: status === 'done' ? undefined : current.freshLead, redo: status === 'done' ? undefined : current.redo })).then(() => onFinish(status, result, run))
    },
    followUp,
  )
  return viewOf(await requireItem(id))
}


const checkAccess = (machine: Machine): Promise<Access> =>
  runRemoteNode<Access & { tool?: string }>(ACCESS_SCRIPT, {}, machine.host, 120_000)
    .then((found) => ({ logs: found.logs, db: databaseAccess(found.db, found.tool ?? '') }))
    .catch((error: unknown) => ({ logs: `could not check (${error instanceof Error ? error.message.slice(0, 120) : 'ssh failed'})`, db: 'could not check' }))

const promptFor = async (item: WorkItem, step: StepName, body: Record<string, unknown>, payload: Record<string, unknown>, access = ''): Promise<string> => {
  if (step === 'understand') return understandPrompt(item, item.design.length > 0 ? remoteDir(item.id, 'design') : null)
  if (step === 'specify') return specifyPrompt(item, item.ideaDoc ? ideaPath(item.id) : null)
  if (step === 'answer') {
    if (!item.answers.some((answer) => answer.sentAt === null)) throw new HttpError(400, 'Answer at least one question first')
    return answerPrompt(item.questions, item.answers)
  }
  if (step === 'clarify') return clarifyAgainPrompt(item.questions, item.answers)
  if (step === 'plan') return planPrompt(decisionsText(item.planDecisions))
  if (step === 'split') return splitPrompt()
  if (step === 'launch') {
    const mode = launchModeOf(body.mode)
    const parallel = atOnceOf(body.parallel, item.launch?.parallel ?? 'fit')
    const wanted = Array.isArray(body.slices) ? body.slices.filter((slice): slice is string => typeof slice === 'string') : []
    const needsRoom = parallel === 'fit' && wanted.length === 0 && mode !== 'stacked'
    const slots = Math.max(1, freeSlots(item, parallel, needsRoom ? await machineRoom() : Infinity))
    const ready = readySlices(item.slices, item.launch?.started ?? [])
    const slices =
      mode === 'stacked'
        ? wanted.length > 0
          ? stackOrder(item.slices, []).filter((slice) => wanted.includes(slice.id))
          : stackOrder(item.slices, item.launch?.started ?? [])
        : mode === 'subagents' && wanted.length > 0
          ? item.slices.filter((slice) => wanted.includes(slice.id))
          : wanted.length > 0
          ? ready.filter((slice) => wanted.includes(slice.id))
          : ready.slice(0, slots)
    if (slices.length === 0) throw new HttpError(400, 'No part is ready to start')
    const spread = mode === 'stacked' && body.spread === true
    Object.assign(payload, { mode, parallel, slices: slices.map((slice) => slice.id), ...(spread ? { spread } : {}) })
    if (item.ticket) void trackBuildPrs(item.ticket)
    const prompt = launchPrompt(slices, mode, parallel === 'fit' ? slices.length : parallel, item.ticket, (item.launch?.started ?? []).filter((id) => slices.some((slice) => slice.id === id)), spread)
    return [auditAnswersText(item), prompt].filter(Boolean).join('\n\n')
  }
  if (step === 'resolve-reply') return resolveReplyPrompt()
  if (step === 'idea-ticket') return ideaTicketPrompt(item.kind === 'idea' ? ideaPath(item.id) : null)
  if (step === 'idea-decide') {
    if (unsentDecisions(item.ideaDecisions) === 0) throw new HttpError(400, 'Answer at least one question first')
    return ideaDecidePrompt(decisionsText(item.ideaDecisions), ideaPath(item.id))
  }
  if (step === 'create-ticket') {
    if (!item.ticketDraft) throw new HttpError(400, 'Draft the ticket first')
    return createTicketPrompt(item.ticketDraft.title, item.ticketDraft.description)
  }
  if (step === 'investigate') return investigatePrompt(access)
  if (step === 'fix') {
    if (!item.alert) throw new HttpError(400, 'Let Claude look into it first')
    return fixPrompt(item.alert.slug)
  }
  if (step === 'task-plan') return taskPlanPrompt()
  if (step === 'task-run') {
    if (typeof body.approve === 'string' && body.approve.trim()) return taskContinuePrompt(body.approve.trim().slice(0, 600), '')
    if (!item.task || item.task.plan.length === 0) throw new HttpError(400, 'Let Claude plan the task first')
    return taskRunPrompt(item.task.plan, '')
  }
  if (step === 'close') {
    const thread = item.links.find((link) => link.kind === 'slack')
    if (!thread) throw new HttpError(400, 'This work item has no Slack alert to close')
    return closePrompt(thread.url, ticketsOfWork(item))
  }
  if (step === 'reply') {
    const thread = item.links.find((link) => link.kind === 'slack')
    if (!item.alert?.reply || !thread) throw new HttpError(400, 'There is no reply or no Slack thread')
    if (item.replySentAt) throw new HttpError(409, 'The reply was already sent')
    return replyPrompt(item.alert.reply, thread.url)
  }
  throw new HttpError(400, 'The app does not know this step. Reload the page.')
}

export const stopWork = async (id: string, team: boolean): Promise<WorkView> => {
  requireId(id)
  if (!team) await change(id, (current) => (current.launch?.goal?.active ? { ...current, launch: { ...current.launch, goal: { ...current.launch.goal, active: false, stopped: 'You stopped the build.' } } } : current))
  stopRun(runKey(id, team))
  return viewOf(await requireItem(id))
}

interface StoredAlerts {
  alerts: AlertEntry[]
  loadedAt: string | null
  error: string | null
  // The last start, whatever came of it: a reading that fails must not be paid for again every few minutes.
  triedAt?: string
  removed?: string[]
}

const MAX_REMOVED = 500
const readAlerts = async (): Promise<StoredAlerts> => ((await readJson(ALERTS_FILE)) as StoredAlerts | null) ?? { alerts: [], loadedAt: null, error: null }

const ALERTS_KEY = 'work-alerts'

export const knownAlerts = async (): Promise<AlertEntry[]> => {
  const [stored, channels] = await Promise.all([readAlerts(), alertChannels()])
  return alertsShown(visibleAlerts(stored.alerts, stored.removed ?? []), channels)
}

export const loadAlerts = async (): Promise<StoredAlerts & { loading: boolean; machineName: string; warning: string | null; channels: AlertChannels }> => {
  const [{ removed = [], ...stored }, channels] = await Promise.all([readAlerts(), alertChannels()])
  const { machine, warning } = await machineFor('alert', null)
  return { ...stored, alerts: orderAlerts(alertsShown(visibleAlerts(stored.alerts, removed), channels)), loading: currentRun(ALERTS_KEY)?.status === 'running', machineName: machine.name, warning, channels: channelsOnly(channels) }
}

export const refreshAlerts = async () => {
  if (currentRun(ALERTS_KEY)?.status === 'running') return loadAlerts()
  const channels = await alertChannelsView()
  if (!isWatching(channels)) throw new HttpError(409, 'No Slack channel is chosen for alerts. Choose one in Settings.')
  const { machine } = await machineFor('alert', null)
  const root = await runRemoteNode<{ root: string | null }>(String.raw`${COMMON}
finish({ root: roots.find(matchesRepo) || null })`, { repo: REPO }, machine.host)
  if (!root.root) throw new HttpError(409, `The code of ${REPO} is not on ${machine.name}, so Claude cannot work there`)
  const before = await readAlerts()
  const removed = new Set(before.removed ?? [])
  const older = olderAlerts(before.alerts, Date.now()).filter((alert) => !removed.has(alert.link))
  await writeJson(ALERTS_FILE, { ...before, triedAt: new Date().toISOString() })
  const followUp: AlertsFollowUp = { type: 'work-alerts' }
  startRun(ALERTS_KEY, { kind: 'work-alerts', prompt: alertsPrompt(channels, ALERT_WINDOW_HOURS, older), path: root.root, sessionId: randomUUID(), resume: false, host: machine.host }, afterAlerts(followUp), followUp)
  return loadAlerts()
}

export const slackRunPlace = async (): Promise<{ host: string; root: string }> => {
  const { machine } = await machineFor('alert', null)
  const root = await runRemoteNode<{ root: string | null }>(String.raw`${COMMON}
finish({ root: roots.find(matchesRepo) || null })`, { repo: REPO }, machine.host)
  if (!root.root) throw new HttpError(409, `The code of ${REPO} is not on ${machine.name}, so Claude cannot work there`)
  return { host: machine.host, root: root.root }
}

interface AlertsFollowUp {
  type: 'work-alerts'
}

export const isAlertsFollowUp = (value: unknown): value is AlertsFollowUp => (value as AlertsFollowUp | null)?.type === 'work-alerts'

export const afterAlerts =
  (_followUp: AlertsFollowUp): OnFinish =>
  (status, result) => {
    void (async () => {
      const fresh = status === 'done' ? parseAlerts(result) : null
      const before = await readAlerts()
      if (fresh) await learnChannelIds(fresh)
      await writeJson(
        ALERTS_FILE,
        fresh
          ? { alerts: mergeAlerts(before.alerts, fresh, parseAlertChecks(result), Date.now()), loadedAt: new Date().toISOString(), error: null, removed: before.removed }
          : { ...before, error: (status === 'done' ? 'Claude did not return a list of alerts' : result).slice(0, 300) },
      )
    })().catch((error: unknown) => console.error('[pr-review] the alert list could not be saved', error))
  }

const ALERTS_EVERY_MS = 60 * 60 * 1000

export const readAlertsHourly = async () => {
  if ((await isPaused()) || !isWatching(await alertChannels())) return
  const { loadedAt, triedAt } = await readAlerts()
  if ([loadedAt, triedAt].some((at) => at && Date.now() - Date.parse(at) < ALERTS_EVERY_MS - 5 * 60 * 1000)) return
  await refreshAlerts()
}

export const removeAlert = async (body: Record<string, unknown>) => {
  const link = cleanLink(body.link)
  if (!link) throw new HttpError(400, 'The alert needs its Slack link')
  const stored = await readAlerts()
  await writeJson(ALERTS_FILE, { ...stored, removed: [...(stored.removed ?? []).filter((known) => known !== link), link].slice(-MAX_REMOVED) })
  return loadAlerts()
}

const trackBuildPrs = async (ticket: string) => {
  try {
    if ((await ensureProjectFor(ticket)) === 'added') await watchNewProject(ticket)
  } catch (error) {
    console.error(`[pr-review] ${ticket} could not be added as a project to follow its pull requests`, error)
  }
}

const adoptFixTicket = async (id: string): Promise<WorkView> => {
  const item = await requireItem(requireId(id))
  const ticket = fixTicketOf(item)
  if (!ticket) throw new HttpError(409, 'No Linear ticket found for this fix')
  const [project, assigned] = await Promise.all([ensureProjectFor(ticket), assignTicketToMe(ticket).catch(() => false)])
  if (project === 'added') await watchStandaloneFix(ticket, id)
  console.log(`[pr-review] fix of ${id}: ${ticket} ${project === 'added' ? 'added as a project' : 'already in a project'}${assigned ? ', assigned to you' : ''}`)
  return viewOf(await change(id, (current) => ({ ...current, fixTicket: { ticket, project, assigned } })))
}

export const investigateAlert = async (body: Record<string, unknown>): Promise<WorkView> => {
  const link = cleanLink(body.link)
  if (!link) throw new HttpError(400, 'The alert needs its Slack link')
  const existing = alertToReuse((await listWork()).items, link)
  if (existing) return existing.step || existing.running ? existing : runStep(existing.id, { step: 'investigate' })
  const created = await createWork({ kind: 'alert', links: [link], title: typeof body.title === 'string' ? body.title : '', notes: typeof body.notes === 'string' ? body.notes : '' })
  return runStep(created.id, { step: 'investigate' })
}

let ticketsCache: { at: number; tickets: OpenTicket[] | null; error: string | null } | null = null
const TICKETS_FRESH_MS = 5 * 60 * 1000

export const ticketsForMe = async (fresh: boolean): Promise<{ tickets: OpenTicket[] | null; error: string | null }> => {
  if (!fresh && ticketsCache && Date.now() - ticketsCache.at < TICKETS_FRESH_MS) return ticketsCache
  try {
    ticketsCache = { at: Date.now(), tickets: await myOpenTickets(), error: null }
  } catch (error) {
    ticketsCache = { at: Date.now(), tickets: null, error: error instanceof Error ? error.message : String(error) }
  }
  return ticketsCache
}

interface StoredCheck {
  lastDay: string | null
}

const israelDay = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
const israelHour = (date: Date) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' }).format(date))

export const dailyCheckDue = (now: Date, lastDay: string | null): boolean => israelHour(now) >= 8 && israelDay(now) !== lastDay

const runDailyChecks = async () => {
  const now = new Date()
  const stored = ((await readJson(CHECK_FILE)) as StoredCheck | null) ?? { lastDay: null }
  if (!dailyCheckDue(now, stored.lastDay)) return
  await writeJson(CHECK_FILE, { lastDay: israelDay(now) })
  const { items } = await listWork()
  for (const item of items) {
    if (item.kind !== 'ticket' || !item.specDir || canvasLinks(item).length === 0 || item.teamRunning) continue
    await runStep(item.id, { step: 'check' }).catch((error: unknown) => console.error('[pr-review] daily spec check could not start for', item.id, error))
  }
}

const CHECK_EVERY_MS = 10 * 60 * 1000
registerTimer({ name: 'spec-check', label: 'Compare the specs with the designs', everyMs: CHECK_EVERY_MS, safety: 'outward', run: unlessPaused(runDailyChecks) })
registerTimer({ name: 'alerts', label: 'Read the alert channels', everyMs: CHECK_EVERY_MS, safety: 'outward', run: readAlertsHourly })


const WAKE_EVERY_MS = 2 * 60 * 1000
registerTimer({ name: 'waiting-builds', label: 'Waiting builds', everyMs: WAKE_EVERY_MS, safety: 'outward', run: wakeWaitingBuilds })
