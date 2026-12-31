import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { currentRun, type OnFinish, startRun, stopRun } from './claude.ts'
import { loadHub, postTicketComment, setTicketState } from './hub.ts'
import { listImprovements } from './improvements.ts'
import { listJobs, requestJob } from './jobs.ts'
import { improvementsForOrchestrator } from '../src/hub/improvements.ts'
import { isAutomatic } from './automation.ts'
import { hostOfPr, type Machine, machineIn, machineOfProject, placements } from './machines.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { repoRoot, runAsUser } from './vm.ts'
import { workSession, continueBuild, drainQueue, findLead, findLeads, type Lead, leadIntro, leadWorktree, markLeadStarted, openRequestedSessions, queueMessage, sessionsPromptFor, setLeadSender, stopWork } from './work.ts'
import type { HubProject } from '../src/hub/hub.ts'
import { keptForOwner } from '../src/work/runAsYou.ts'
import { openOfTestText, parseTestSettled } from '../src/hub/testSettled.ts'
import { openOfLastTest, settleFromChat } from './devtestMarks.ts'
import { answerText, mergeAsked, type OpenQuestion, openQuestionsOf, openQuestionsText, parseQuestions, questionsInChat, withAnswer, withdrawn } from '../src/hub/openQuestions.ts'
import {
  fromPrKey,
  fromPrText,
  type Handoff,
  handoffPrompt,
  MAX_RELAY_HOPS,
  parseActions,
  runsByItself,
  slackPostText,
  commandResultText,
  parseHandoffs,
  type OrchestratorAction,
  relayText,
  ORCHESTRATOR_MODEL,
  type OrchestratorMessage,
  afterRules,
  needsRules,
  orchestratorPrompt,
  type RulesSent,
  type OrchestratorView,
} from '../src/hub/orchestrator.ts'

const FILE = path.join(DATA_DIR, 'orchestrators.json')
const TICKET_ID = /^[A-Z][A-Z0-9]*-\d+$/
const MAX_TEXT = 20_000
const MAX_MESSAGES = 400

interface Stored {
  sessionId: string | null
  cwd: string | null
  machine: string | null
  started: boolean
  fallbackUntil: string | null
  messages: OrchestratorMessage[]
  fromPr?: string[]
  leadOf?: string | null
  questions?: OpenQuestion[]
  rules?: RulesSent
}

const EMPTY: Stored = { sessionId: null, cwd: null, machine: null, started: false, fallbackUntil: null, messages: [] }

const readAll = async (): Promise<Record<string, Stored>> => ((await readJson(FILE)) as Record<string, Stored> | null) ?? {}

let writing: Promise<unknown> = Promise.resolve()
const change = (ticket: string, apply: (stored: Stored) => Stored): Promise<Stored> => {
  const next = writing.then(async () => {
    const all = await readAll()
    const stored = apply({ ...EMPTY, ...all[ticket] })
    await writeJson(FILE, { ...all, [ticket]: { ...stored, messages: stored.messages.slice(-MAX_MESSAGES) } })
    return stored
  })
  writing = next.catch(() => undefined)
  return next
}

export const requireTicket = (value: unknown): string => {
  const ticket = String(value ?? '').trim().toUpperCase()
  if (!TICKET_ID.test(ticket)) throw new HttpError(400, 'Enter a ticket id like ANCR-1234')
  return ticket
}

export const orchestratorKey = (ticket: string) => `orchestrator:${ticket.toLowerCase()}`

export const runKeyOf = async (ticket: string): Promise<string> => (await findLead(ticket))?.key ?? orchestratorKey(ticket)

const isBusy = async (ticket: string): Promise<boolean> => currentRun(await runKeyOf(ticket))?.status === 'running' || starting.has(ticket)

// Of every project at once: each file is read one time, not once for each project.
export const loadOrchestrators = async (tickets: readonly string[]): Promise<Map<string, OrchestratorView>> => {
  const [all, leads, places] = await Promise.all([readAll(), findLeads(tickets), placements()])
  return new Map(tickets.map((ticket) => [ticket, viewOf(ticket, { ...EMPTY, ...all[ticket] }, leads.get(ticket) ?? null, machineIn(places, ticket))]))
}

export const loadOrchestrator = async (ticket: string): Promise<OrchestratorView> => (await loadOrchestrators([ticket])).get(ticket) as OrchestratorView

const askedByOf = (stored: Stored): OpenQuestion['askedBy'] => (stored.leadOf ? 'lead' : 'orchestrator')

const questionsOf = (ticket: string, stored: Stored): OpenQuestion[] => openQuestionsOf(stored.questions ?? [], questionsInChat(ticket, stored.messages, askedByOf(stored)))

export const allQuestions = async (tickets: readonly string[]): Promise<OpenQuestion[]> => {
  const all = await readAll()
  return tickets.flatMap((ticket) => questionsOf(ticket, { ...EMPTY, ...all[ticket] }))
}

const viewOf = (ticket: string, stored: Stored, lead: Lead | null, usual: Machine): OrchestratorView => {
  const machine = lead?.machine ?? usual
  return {
    ticket,
    lead: lead ? { id: lead.id, title: lead.title, workMessages: lead.workMessages } : null,
    queued: lead?.queued ?? [],
    questions: questionsOf(ticket, stored),
    machine: machine.name,
    cwd: stored.cwd,
    started: stored.started,
    running: currentRun(lead?.key ?? orchestratorKey(ticket))?.status === 'running',
    model: ORCHESTRATOR_MODEL,
    messages: stored.messages,
  }
}

const sessionsOf = async (repo: string, numbers: number[]) => {
  const [owner, name] = repo.split('/')
  const found = new Map<number, string>()
  await Promise.all(
    numbers.map(async (number) => {
      const review = (await readJson(path.join(DATA_DIR, `${owner}__${name}__${number}.review.json`))) as { target?: { sessionId?: string } | null } | null
      if (review?.target?.sessionId) found.set(number, review.target.sessionId.slice(0, 8))
    }),
  )
  return found
}

const improvementsText = async (ticket: string): Promise<string> => {
  try {
    const [{ items }, { jobs }] = await Promise.all([listImprovements(ticket), listJobs(ticket)])
    return improvementsForOrchestrator(items, jobs)
  } catch (error) {
    console.error(`[pr-review] ${orchestratorKey(ticket)} could not read the improvement requests`, error)
    return ''
  }
}

const openTestText = async (ticket: string): Promise<string> => {
  try {
    return openOfTestText(await openOfLastTest((await listJobs(ticket)).jobs))
  } catch (error) {
    console.error(`[pr-review] ${orchestratorKey(ticket)} could not read the last test on demo`, error)
    return ''
  }
}

const send = async (ticket: string, text: string, model: string, retried: boolean, hop = 0, fromApp = false, thenBuild: string | null = null): Promise<void> => {
  const project = (await loadHub(false)).projects.find((candidate) => candidate.ticket === ticket)
  if (!project) throw new HttpError(404, `${ticket} is not one of your projects`)
  const before = { ...EMPTY, ...(await readAll())[ticket] }
  const lead = await findLead(ticket)
  if (lead) return sendToLead(ticket, project, lead, before, text, model, retried, hop, fromApp, thenBuild)
  const key = orchestratorKey(ticket)
  const machine = await machineOfProject(ticket)
  const moved = before.machine !== null && before.machine !== machine.id
  const repo = project.prs[0]?.repo ?? process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
  const cwd = !moved && before.cwd ? before.cwd : ((await repoRoot(repo, machine.host)).root ?? null)
  if (!cwd) throw new HttpError(409, `The code of ${repo} is not on ${machine.name}`)
  const first = moved || !before.started
  const sessionId = !moved && before.sessionId ? before.sessionId : randomUUID()
  const sessions = await sessionsOf(repo, project.prs.map((pr) => pr.number))
  const improvements = await improvementsText(ticket)
  const full = first || needsRules(before.rules, sessionId)
  const prompt = orchestratorPrompt({ first: full, project, machine: machine.name, sessionOf: (number) => sessions.get(number) ?? null, at: new Date().toISOString(), message: text, improvements, questions: [openQuestionsText(questionsOf(ticket, before)), await openTestText(ticket)].filter(Boolean).join('\n\n') })
  await change(ticket, (stored) => ({
    ...stored,
    cwd,
    sessionId,
    machine: machine.id,
    started: first ? false : stored.started,
    messages: retried ? stored.messages : [...stored.messages, { role: 'me', text, at: new Date().toISOString(), fromApp: fromApp || undefined }],
  }))
  const followUp: OrchestratorFollowUp = { type: 'orchestrator', ticket, text, model, retried, hop, rules: { session: sessionId, full } }
  startRun(key, { kind: 'orchestrator', prompt, path: cwd, sessionId, resume: !first, host: machine.host }, afterOrchestrator(followUp), followUp)
}

const sendToLead = async (ticket: string, project: HubProject, lead: Lead, before: Stored, text: string, model: string, retried: boolean, hop: number, fromApp: boolean, thenBuild: string | null): Promise<void> => {
  const cwd = await leadWorktree(lead)
  const repo = project.prs[0]?.repo ?? process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
  const sessions = await sessionsOf(repo, project.prs.map((pr) => pr.number))
  const improvements = await improvementsText(ticket)
  const full = needsRules(before.rules, lead.sessionId)
  const intro = await leadIntro(lead, cwd)
  const machines = await sessionsPromptFor(lead.id, lead.machine.name, full)
  const prompt = [intro, machines, orchestratorPrompt({ first: full, lead: true, project, machine: lead.machine.name, sessionOf: (number) => sessions.get(number) ?? null, at: new Date().toISOString(), message: text, improvements, questions: [openQuestionsText(questionsOf(ticket, before)), await openTestText(ticket)].filter(Boolean).join('\n\n') })].filter(Boolean).join('\n\n')
  await change(ticket, (stored) => ({
    ...stored,
    messages: retried ? stored.messages : [...stored.messages, { role: 'me', text, at: new Date().toISOString(), fromApp: fromApp || undefined }],
  }))
  const followUp: OrchestratorFollowUp = { type: 'orchestrator', ticket, text, model, retried, hop, lead: lead.id, leadSession: lead.sessionId, thenBuild: thenBuild ?? undefined, rules: { session: lead.sessionId, full } }
  startRun(lead.key, { kind: 'orchestrator', prompt, path: cwd, sessionId: lead.sessionId, resume: true, host: lead.machine.host, policy: 'orchestrator-lead' }, afterOrchestrator(followUp), followUp)
}

interface OrchestratorFollowUp {
  type: 'orchestrator'
  ticket: string
  text: string
  model: string
  retried: boolean
  hop?: number
  lead?: string
  leadSession?: string
  thenBuild?: string
  rules?: { session: string; full: boolean }
}

export const isOrchestratorFollowUp = (value: unknown): value is OrchestratorFollowUp => {
  const followUp = value as Partial<OrchestratorFollowUp> | null
  return (
    typeof followUp === 'object' &&
    followUp !== null &&
    followUp.type === 'orchestrator' &&
    typeof followUp.ticket === 'string' &&
    TICKET_ID.test(followUp.ticket) &&
    typeof followUp.text === 'string' &&
    typeof followUp.model === 'string' &&
    typeof followUp.retried === 'boolean'
  )
}

export const afterOrchestrator =
  ({ ticket, text, model, retried, hop = 0, lead, leadSession, thenBuild, rules }: OrchestratorFollowUp): OnFinish =>
  (status, result) => {
    const at = new Date().toISOString()
    const handed = status === 'done' ? parseHandoffs(result) : { text: result, handoffs: [] }
    const acted = status === 'done' ? parseActions(handed.text) : { text: handed.text, actions: [] }
    const tested = status === 'done' ? parseTestSettled(acted.text) : { text: acted.text, settled: [] }
    const asked = status === 'done' ? parseQuestions(tested.text) : { text: tested.text, asks: [], settled: [] }
    const parsed = { text: asked.text, handoffs: handed.handoffs, actions: acted.actions }
    void change(ticket, (stored) => ({
      ...stored,
      questions: asked.asks.length + asked.settled.length > 0 ? mergeAsked(stored.questions ?? [], { project: ticket, askedBy: lead ? 'lead' : 'orchestrator', at, asks: asked.asks, settled: asked.settled, found: questionsInChat(ticket, stored.messages, askedByOf(stored)) }) : stored.questions,
      started: stored.started || (status === 'done' && !lead),
      rules: rules ? afterRules(stored.rules, { ...rules, done: status === 'done' }) : stored.rules,
      leadOf: lead && status === 'done' ? (leadSession ?? lead) : stored.leadOf,
      messages: [
        ...stored.messages,
        { role: 'claude', text: parsed.text || 'No answer.', at, failed: status === 'error' || undefined, model, handoffs: parsed.handoffs.length > 0 ? parsed.handoffs : undefined, actions: parsed.actions.length > 0 ? parsed.actions : undefined },
      ],
    }))
      .then(async () => {
        if (tested.settled.length > 0) await settleFromChat(ticket, (await listJobs(ticket)).jobs, tested.settled).catch((error: unknown) => console.error(`[pr-review] ${ticket} what is settled could not be saved`, error))
        if (lead && status === 'done') await markLeadStarted(lead)
        if (lead && status === 'done') await openRequestedSessions(lead, [result]).catch((error: unknown) => console.error(`[pr-review] ${ticket} sessions could not be opened`, error))
        if (thenBuild) await continueBuild(thenBuild).catch((error: unknown) => console.error(`[pr-review] ${ticket} the build could not go on`, error))
        const leadId = (await findLead(ticket))?.id
        if (leadId) await drainQueue(leadId).catch((error: unknown) => console.error(`[pr-review] ${ticket} waiting messages could not be sent`, error))
        if (parsed.actions.length > 0 && (await isAutomatic(ticket))) for (const [position, action] of parsed.actions.entries()) if (runsByItself(action)) await doAction(ticket, at, position).catch((error: unknown) => console.error(`[pr-review] ${orchestratorKey(ticket)} action failed`, error))
        if (parsed.handoffs.length === 0 || hop >= MAX_RELAY_HOPS || !(await isAutomatic(ticket))) return
        for (const position of parsed.handoffs.keys()) await sendHandoff(ticket, at, position, hop).catch((error: unknown) => console.error(`[pr-review] ${orchestratorKey(ticket)} hand-off failed`, error))
      })
      .catch((error: unknown) => console.error(`[pr-review] ${orchestratorKey(ticket)} answer could not be saved`, error))
  }

const changeHandoff = (ticket: string, at: string, position: number, apply: (handoff: Handoff) => Handoff) =>
  change(ticket, (stored) => ({
    ...stored,
    messages: stored.messages.map((message) => (message.at === at && message.handoffs ? { ...message, handoffs: message.handoffs.map((handoff, index) => (index === position ? apply(handoff) : handoff)) } : message)),
  }))

const handoffAt = async (ticket: string, at: string, position: number): Promise<Handoff> => {
  const handoff = (await readAll())[ticket]?.messages.find((message) => message.at === at)?.handoffs?.[position]
  if (!handoff) throw new HttpError(404, 'That message does not exist any more')
  return handoff
}

interface HandoffFollowUp {
  type: 'handoff'
  ticket: string
  at: string
  position: number
  hop: number
}

export const isHandoffFollowUp = (value: unknown): value is HandoffFollowUp => {
  const followUp = value as Partial<HandoffFollowUp> | null
  return (
    typeof followUp === 'object' &&
    followUp !== null &&
    followUp.type === 'handoff' &&
    typeof followUp.ticket === 'string' &&
    TICKET_ID.test(followUp.ticket) &&
    typeof followUp.at === 'string' &&
    typeof followUp.position === 'number' &&
    typeof followUp.hop === 'number'
  )
}

const RELAY_RETRY_MS = 15_000
const RELAY_TRIES = 40

const relayAnswer = async (ticket: string, at: string, position: number, hop: number, tries = 0): Promise<void> => {
  const handoff = await handoffAt(ticket, at, position)
  if (handoff.relayed || (handoff.state !== 'answered' && handoff.state !== 'failed')) return
  if (await isBusy(ticket)) {
    if (tries < RELAY_TRIES) setTimeout(() => void relayAnswer(ticket, at, position, hop, tries + 1).catch(() => undefined), RELAY_RETRY_MS)
    return
  }
  await changeHandoff(ticket, at, position, (before) => ({ ...before, relayed: true }))
  const stored = { ...EMPTY, ...(await readAll())[ticket] }
  await send(ticket, relayText(handoff.number, handoff.state === 'failed', handoff.answer ?? ''), ORCHESTRATOR_MODEL, false, hop + 1, true)
}

export const afterHandoff =
  ({ ticket, at, position, hop }: HandoffFollowUp): OnFinish =>
  (status, result) => {
    void changeHandoff(ticket, at, position, (before) => ({ ...before, state: status === 'done' ? 'answered' : 'failed', answer: result.slice(0, 20_000) }))
      .then(async () => {
        if (await isAutomatic(ticket)) await relayAnswer(ticket, at, position, hop)
      })
      .catch((error: unknown) => console.error(`[pr-review] ${orchestratorKey(ticket)} hand-off answer could not be saved`, error))
  }

const sendHandoff = async (ticket: string, at: string, position: number, hop: number): Promise<void> => {
  const handoff = await handoffAt(ticket, at, position)
  if (handoff.state !== 'proposed' && handoff.state !== 'failed') throw new HttpError(409, 'Already sent')
  const project = (await loadHub(false)).projects.find((candidate) => candidate.ticket === ticket)
  const pr = project?.prs.find((candidate) => candidate.number === handoff.number)
  if (!pr) throw new HttpError(404, `#${handoff.number} is not a PR of ${ticket}`)
  const [owner, name] = pr.repo.split('/')
  const review = (await readJson(path.join(DATA_DIR, `${owner}__${name}__${pr.number}.review.json`))) as { target?: { cwd?: string; sessionId?: string } | null } | null
  const target = review?.target
  if (!target?.cwd || !target.sessionId) throw new HttpError(409, `#${pr.number} has no conversation with Claude yet. Open the PR and choose one.`)
  const key = `${pr.repo}#${pr.number}`.toLowerCase()
  if (currentRun(key)?.status === 'running') throw new HttpError(409, `Claude is already working on #${pr.number}. Try again when it is done.`)
  const followUp: HandoffFollowUp = { type: 'handoff', ticket, at, position, hop }
  await changeHandoff(ticket, at, position, (before) => ({ ...before, state: 'sent', answer: undefined, relayed: false }))
  startRun(
    key,
    { kind: 'chat', prompt: handoffPrompt(ticket, handoff.text), path: target.cwd, sessionId: target.sessionId, resume: true, host: hostOfPr({ owner, repo: name, number: pr.number }) },
    afterHandoff(followUp),
    followUp,
  )
}

const changeAction = (ticket: string, at: string, position: number, apply: (action: OrchestratorAction) => OrchestratorAction) =>
  change(ticket, (stored) => ({
    ...stored,
    messages: stored.messages.map((message) => (message.at === at && message.actions ? { ...message, actions: message.actions.map((action, index) => (index === position ? apply(action) : action)) } : message)),
  }))

const doAction = async (ticket: string, at: string, position: number): Promise<void> => {
  const action = (await readAll())[ticket]?.messages.find((message) => message.at === at)?.actions?.[position]
  if (!action) throw new HttpError(404, 'That action does not exist any more')
  if (action.status !== 'proposed' && action.status !== 'failed') throw new HttpError(409, 'Already done')
  const project = (await loadHub(false)).projects.find((candidate) => candidate.ticket === ticket)
  const knownTicket = action.ticket === ticket || project?.tickets.some((known) => known.id === action.ticket) === true
  if (action.kind !== 'slack' && action.kind !== 'command' && !(project && knownTicket)) {
    await changeAction(ticket, at, position, (before) => ({ ...before, status: 'failed', detail: `${action.ticket} is not a ticket of ${ticket}` }))
    return
  }
  await changeAction(ticket, at, position, (before) => ({ ...before, status: 'running', detail: undefined }))
  try {
    if (action.kind === 'comment') {
      const detail = await postTicketComment(action.ticket, action.text)
      await changeAction(ticket, at, position, (before) => ({ ...before, status: 'done', detail }))
      return
    }
    if (action.kind === 'slack') {
      if (!action.thread) throw new HttpError(400, 'The reply has no Slack thread')
      if (await isBusy(ticket)) throw new HttpError(409, 'Claude on the project is working. Click again when it is done.')
      await changeAction(ticket, at, position, (before) => ({ ...before, status: 'done', detail: 'Claude posts it; the answer below has the link' }))
      await send(ticket, slackPostText(action.thread, action.text), ORCHESTRATOR_MODEL, false, 0, true)
      return
    }
    if (action.kind === 'command') {
      const kept = keptForOwner(action.text)
      if (kept) throw new HttpError(403, kept)
      void runCommand(ticket, at, position, action)
      return
    }
    if (action.kind === 'state') {
      const detail = await setTicketState(action.ticket, action.state ?? '')
      await changeAction(ticket, at, position, (before) => ({ ...before, status: 'done', detail }))
      void refreshHubSoon()
      return
    }
    const { jobs } = await requestJob(ticket, { kind: 'implement', subject: action.ticket, input: { task: action.ticket, instructions: action.text } })
    const job = jobs.findLast((candidate) => candidate.kind === 'implement' && candidate.subject === action.ticket)
    await changeAction(ticket, at, position, (before) => ({ ...before, status: 'started', jobId: job?.id, detail: job?.state === 'running' || job?.state === 'queued' ? undefined : 'Another Claude was already working on it' }))
  } catch (error) {
    await changeAction(ticket, at, position, (before) => ({ ...before, status: 'failed', detail: error instanceof Error ? error.message : String(error) }))
  }
}

const COMMAND_TIMEOUT_MS = 10 * 60_000
const RELAY_WAIT_MS = 30_000
const COMMAND_RELAY_TRIES = 40

const runCommand = async (ticket: string, at: string, position: number, action: OrchestratorAction): Promise<void> => {
  const cwd = action.cwd ?? ''
  try {
    const machine = await machineOfProject(ticket)
    const { exitCode, output } = await runAsUser(machine.host, cwd, action.text, COMMAND_TIMEOUT_MS)
    await changeAction(ticket, at, position, (before) => ({ ...before, status: exitCode === 0 ? 'done' : 'failed', exitCode, output, detail: exitCode === null ? 'Stopped after 10 minutes' : (exitCode === 0 ? 'it worked' : `it failed with code ${exitCode}`) }))
    await relayCommand(ticket, commandResultText(cwd, action.text, exitCode, output))
  } catch (error) {
    await changeAction(ticket, at, position, (before) => ({ ...before, status: 'failed', detail: error instanceof Error ? error.message : String(error) }))
  }
}

const relayCommand = async (ticket: string, text: string, tries = 0): Promise<void> => {
  const busy = await isBusy(ticket)
  if (busy && tries < COMMAND_RELAY_TRIES) {
    setTimeout(() => void relayCommand(ticket, text, tries + 1), RELAY_WAIT_MS)
    return
  }
  if (busy) return
  await send(ticket, text, ORCHESTRATOR_MODEL, false, 0, true).catch((error: unknown) => console.error(`[pr-review] ${orchestratorKey(ticket)} could not get the command output`, error))
}

const refreshHubSoon = () => loadHub(true).catch(() => undefined)

export const orchestratorAction = async (ticket: string, body: Record<string, unknown>): Promise<OrchestratorView> => {
  const { at, position } = handoffInput(body)
  if (body.skip === true) {
    await changeAction(ticket, at, position, (before) => (before.status === 'proposed' || before.status === 'failed' ? { ...before, status: 'skipped' } : before))
    return loadOrchestrator(ticket)
  }
  await doAction(ticket, at, position)
  return loadOrchestrator(ticket)
}

const handoffInput = (body: Record<string, unknown>) => {
  if (typeof body.at !== 'string' || typeof body.position !== 'number' || !Number.isInteger(body.position) || body.position < 0) throw new HttpError(400, 'Choose the message first')
  return { at: body.at, position: body.position }
}

export const sendOrchestratorHandoff = async (ticket: string, body: Record<string, unknown>): Promise<OrchestratorView> => {
  const { at, position } = handoffInput(body)
  await sendHandoff(ticket, at, position, MAX_RELAY_HOPS)
  return loadOrchestrator(ticket)
}

export const relayOrchestratorAnswer = async (ticket: string, body: Record<string, unknown>): Promise<OrchestratorView> => {
  const { at, position } = handoffInput(body)
  if (await isBusy(ticket)) throw new HttpError(409, 'Claude on the project is working. Try again when it is done.')
  await relayAnswer(ticket, at, position, MAX_RELAY_HOPS)
  return loadOrchestrator(ticket)
}

const starting = new Set<string>()

export const runOrchestrator = async (ticket: string, body: Record<string, unknown>): Promise<OrchestratorView> => {
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, MAX_TEXT) : ''
  if (!text) throw new HttpError(400, 'Write a message first')
  const lead = body.queue === true ? await findLead(ticket) : null
  if (lead && (await isBusy(ticket))) {
    await queueMessage(lead.id, text, 'lead')
    return loadOrchestrator(ticket)
  }
  if (await isBusy(ticket)) throw new HttpError(409, 'Claude on the project is already working')
  starting.add(ticket)
  try {
    const stored = { ...EMPTY, ...(await readAll())[ticket] }
    await send(ticket, text, ORCHESTRATOR_MODEL, false)
  } finally {
    starting.delete(ticket)
  }
  return loadOrchestrator(ticket)
}

const MAX_NOTE = 4000

// Your answer goes to the lead the way the project page's Send does, as your message; only then is the question marked answered.
export const answerQuestion = async (ticket: string, body: Record<string, unknown>): Promise<OrchestratorView> => {
  const id = typeof body.id === 'string' ? body.id : ''
  const question = questionsOf(ticket, { ...EMPTY, ...(await readAll())[ticket] }).find((candidate) => candidate.id === id)
  if (!question) throw new HttpError(404, 'That question does not exist any more')
  if (question.state !== 'open') throw new HttpError(409, 'That question is already answered')
  const at = new Date().toISOString()
  const keep = (next: OpenQuestion) => change(ticket, (stored) => ({ ...stored, questions: [...(stored.questions ?? []).filter((candidate) => candidate.id !== id), next] }))
  if (body.dismiss === true) {
    await keep(withdrawn(question, at))
    return loadOrchestrator(ticket)
  }
  const choice = typeof body.choice === 'string' && question.options.some((option) => option.key === body.choice) ? body.choice : null
  const note = typeof body.text === 'string' ? body.text.trim().slice(0, MAX_NOTE) : ''
  if (!choice && !note) throw new HttpError(400, 'Pick an option or write your answer')
  await runOrchestrator(ticket, { text: answerText(question, choice, note), queue: true })
  await keep(withAnswer(question, choice, at, note))
  return loadOrchestrator(ticket)
}

const MAX_FROM_PR = 300

export const listFromPr = async (ticket: string) => ({ sent: (await readAll())[ticket]?.fromPr ?? [] })

export const sendFromPr = async (ticket: string, body: Record<string, unknown>) => {
  const pr = typeof body.pr === 'number' && Number.isInteger(body.pr) ? body.pr : 0
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, MAX_TEXT) : ''
  if (!pr || !text) throw new HttpError(400, 'A message needs its PR number and text')
  const project = (await loadHub(false)).projects.find((candidate) => candidate.ticket === ticket)
  if (!project?.prs.some((candidate) => candidate.number === pr)) throw new HttpError(400, `#${pr} is not a pull request of ${ticket}`)
  if (await isBusy(ticket)) throw new HttpError(409, 'Claude on the project is working; send it once it stops')
  const key = fromPrKey(pr, text)
  starting.add(ticket)
  try {
    await change(ticket, (stored) => ({ ...stored, fromPr: [...(stored.fromPr ?? []).filter((known) => known !== key), key].slice(-MAX_FROM_PR) }))
    await send(ticket, fromPrText(pr, text), ORCHESTRATOR_MODEL, false, 0, true)
  } finally {
    starting.delete(ticket)
  }
  return listFromPr(ticket)
}

setLeadSender((ticket, text, thenBuild) => send(ticket, text, ORCHESTRATOR_MODEL, false, 0, false, thenBuild))

export const stopOrchestrator = async (ticket: string): Promise<OrchestratorView> => {
  const lead = await findLead(ticket)
  if (lead) await stopWork(lead.id, false)
  else stopRun(orchestratorKey(ticket))
  return loadOrchestrator(ticket)
}

export const resetOrchestrator = async (ticket: string): Promise<OrchestratorView> => {
  if (await isBusy(ticket)) throw new HttpError(409, 'Stop Claude on the project first')
  await change(ticket, (stored) => ({ ...EMPTY, fallbackUntil: stored.fallbackUntil, questions: stored.questions?.filter((question) => question.state !== 'open') }))
  return loadOrchestrator(ticket)
}

export const orchestratorSession = async (ticket: string): Promise<{ sessionId: string; cwd: string; host: string } | null> => {
  const lead = await findLead(ticket)
  if (lead) return workSession(lead.id)
  const stored = { ...EMPTY, ...(await readAll())[ticket] }
  if (!stored.sessionId || !stored.cwd || !stored.started) return null
  return { sessionId: stored.sessionId, cwd: stored.cwd, host: (await machineOfProject(ticket)).host }
}
