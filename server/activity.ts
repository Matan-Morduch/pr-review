import path from 'node:path'
import { listAgents } from './agents.ts'
import { automationState } from './automation.ts'
import { ciNow } from './ciToday.ts'
import { askedLast, currentRun, onRunEnd, type RunView, startRun, stopRun } from './claude.ts'
import { events } from './events.ts'
import { readProjects, shownHub } from './hub.ts'
import { agentTranscript, allJobs, dailyRuns, jobSteps, markJobSeen, messageAgent, retryAgent, stopJob, takeWaitingMessage, waitingMessageOf } from './jobs.ts'
import { readVpnStates } from './vpn.ts'
import { vpnStateOf } from '../src/hub/vpn.ts'
import { allMachines, DEFAULT_MACHINE, hostOfPr, investigationMachine, knownLoads, machineLoads, machineOfProject, placements, shownLoads } from './machines.ts'
import { runOrchestrator, stopOrchestrator } from './orchestrator.ts'
import { queuedKeys, queuedRun } from './runQueue.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { readTranscript } from './vm.ts'
import { listWaits } from './waits.ts'
import { sessionsByMachine } from './machineSessions.ts'
import type { SessionRow } from '../src/factory/activity/machineSessions.ts'
import { listWork, loadWork, runStep, stopWork, unqueueMessage } from './work.ts'
import { aboutJob } from '../src/factory/activity/runNames.ts'
import { latestUpdate } from '../src/factory/activity/runStatus.ts'
import { placesOf } from '../src/factory/projectOf.ts'
import { type DailyRow, canOf, type MachineRow, placeOfRun, type RunRow, runWhat, waitsForText } from '../src/factory/activity/activityView.ts'
import { shortPrTitle } from '../src/lib/prTitle.ts'
import type { AppEvent } from '../src/factory/events.ts'
import { runCosts } from '../src/factory/runCost.ts'
import { runEnd } from '../src/factory/runText.ts'
import { tierOf, withReadyRule } from '../src/lib/runPolicy.ts'
import { machineOfHost } from '../src/hub/agentMachines.ts'
import { describeRun } from '../src/hub/agentsView.ts'
import { DAILY, type Job, jobSummary, laneOf, MAX_PARALLEL } from '../src/hub/jobs.ts'
import { workOnMachines } from '../src/factory/placements.ts'
import { plainSshReason } from '../src/lib/machineHealth.ts'
import { cpuBusy, recommendMachine } from '../src/hub/machinePick.ts'
import { parsePrRef } from '../src/lib/prRef.ts'
import { hostname } from 'node:os'

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const DAY_MS = 24 * 60 * 60_000
const MAX_FINISHED = 40
const LOAD_COUNTS_MS = 10 * 60_000
const MAX_LINES = 300
const MAX_MESSAGE = 8000
const GB = 1024 ** 3

/* ---------- messages that wait for a run on a PR to end ---------- */

const MESSAGES_FILE = path.join(DATA_DIR, 'run-messages.json')
type Messages = Record<string, { text: string; at: string }>
const readMessages = async (): Promise<Messages> => ((await readJson(MESSAGES_FILE)) as Messages | null) ?? {}
let writing: Promise<unknown> = Promise.resolve()
const changeMessages = <T>(apply: (before: Messages) => { next: Messages; answer: T }): Promise<T> => {
  const done = writing.then(async () => {
    const { next, answer } = apply(await readMessages())
    await writeJson(MESSAGES_FILE, next)
    return answer
  })
  writing = done.catch(() => undefined)
  return done
}
const takePrMessage = (key: string) =>
  changeMessages((before) => {
    const { [key]: taken, ...next } = before
    return { next, answer: taken?.text ?? null }
  })
const addPrMessage = (key: string, text: string) => changeMessages((before) => ({ next: { ...before, [key]: { text: [before[key]?.text, text].filter(Boolean).join('\n\n'), at: new Date().toISOString() } }, answer: null }))

const refOf = (key: string) => {
  const ref = parsePrRef(key, REPO)
  if (!ref) throw new HttpError(400, 'Which pull request?')
  return ref
}

const prSession = async (key: string) => {
  const ref = refOf(key)
  const review = (await readJson(path.join(DATA_DIR, `${ref.owner}__${ref.repo}__${ref.number}.review.json`))) as { target?: { cwd: string; sessionId: string } | null } | null
  if (!review?.target) throw new HttpError(409, 'This pull request has no Claude session to continue')
  return { ref, target: review.target }
}

const sendToPr = async (key: string, text: string): Promise<void> => {
  const { ref, target } = await prSession(key)
  if (currentRun(key)?.status === 'running') throw new HttpError(409, 'Claude is already working on this PR')
  startRun(key, { kind: 'chat', prompt: withReadyRule('chat', text), path: target.cwd, sessionId: target.sessionId, resume: true, host: hostOfPr(ref) })
}

const deliver = async (key: string, run: RunView): Promise<void> => {
  if (placeOfRun(key).type !== 'pr' || runEnd(run.status, run.result) === 'stopped-by-you' || !(await readMessages())[key]) return
  const text = await takePrMessage(key)
  if (text) await sendToPr(key, text).catch((error: unknown) => addPrMessage(key, text).then(() => Promise.reject(error)))
}
onRunEnd((key, run) => void deliver(key, run).catch((error: unknown) => console.error(`[pr-review] the waiting message for ${key} could not be sent`, error)))

/* ---------- runs ---------- */

interface RunFacts {
  started: AppEvent | null
  finished: AppEvent | null
}

const factsOfDay = (all: readonly AppEvent[], now: number): Map<string, RunFacts> => {
  const facts = new Map<string, RunFacts>()
  for (let at = all.length - 1; at >= 0; at -= 1) {
    const event = all[at]
    if (now - Date.parse(event.at) > DAY_MS) break
    if (event.type !== 'run.started' && event.type !== 'run.finished') continue
    const key = String(event.data?.key ?? '')
    const known = facts.get(key) ?? { started: null, finished: null }
    if (event.type === 'run.started') known.started ??= event
    else known.finished ??= event
    facts.set(key, known)
  }
  return facts
}

const number = (value: unknown) => (typeof value === 'number' ? value : null)
const toolsOf = (run: RunView | null) => (run ? run.events.filter((event) => event.t === 'tool').length : null)

const projectsNow = async () => {
  const { projects } = await shownHub().catch(() => ({ projects: [] as Awaited<ReturnType<typeof shownHub>>['projects'] }))
  return projects
}
const prTitles = (projects: Awaited<ReturnType<typeof projectsNow>>) =>
  new Map(projects.flatMap((project) => project.prs.map((pr) => [`${pr.repo}#${pr.number}`.toLowerCase(), { title: shortPrTitle(pr.title), ticket: project.ticket }] as const)))

const listRuns = async (): Promise<RunRow[]> => {
  const now = Date.now()
  const [agents, jobs, all, projects, machines, { items }] = await Promise.all([listAgents(true), allJobs(), events.all(), projectsNow(), allMachines(), listWork()])
  const facts = factsOfDay(all, now)
  const costs = runCosts(all)
  const titles = prTitles(projects)
  const places = placesOf(projects)
  const aboutOf = (job: Job) => aboutJob(job, projects.find((project) => project.ticket === job.ticket)?.prs ?? [], places)
  const jobRef = (job: Job) => ({ id: job.id, lane: laneOf(job), what: runWhat(`job:${job.kind}`), on: aboutOf(job).on })
  const down = new Set(knownLoads().filter((load) => !load.reachable && now - Date.parse(load.checkedAt) < LOAD_COUNTS_MS).map((load) => load.id))
  const byId = new Map(jobs.map((job) => [job.id, job]))
  const nameOf = new Map(machines.map((machine) => [machine.id, machine.name]))
  const machineOf = (host: unknown) => (typeof host === 'string' ? (nameOf.get(machineOfHost(host, machines, hostname()) ?? '') ?? null) : null)
  const describe = (key: string, kind: string) => {
    const where = describeRun(key, kind, Object.fromEntries(items.map((item) => [item.id, item.title])))
    const pr = titles.get(key.replace(/^.*:/, ''))
    return { what: runWhat(kind, where.title), on: pr ? `${where.subject} ${pr.title}` : (where.ticket && places.nameOf(where.ticket)) || where.subject, about: where.ticket, pr: placeOfRun(key).type === 'pr' ? key : null, ticket: where.ticket ?? pr?.ticket ?? '', href: where.href }
  }
  const row = (key: string, kind: string, state: RunRow['state'], hasSession: boolean, over: Partial<RunRow>): RunRow => {
    const { finished, started } = facts.get(key) ?? { finished: null, started: null }
    const live = state === 'running' ? currentRun(key) : null
    const ended = state === 'running' || state === 'queued' ? null : finished
    return {
      id: key, kind, tier: kind === 'herdr' ? tierOf('herdr-session') : tierOf(kind), ...describe(key, kind), by: started?.by ?? null, state, machine: machineOf(started?.data?.host ?? finished?.data?.host),
      startedAt: live?.startedAt ?? null, finishedAt: ended?.at ?? null, tools: live ? toolsOf(live) : number(ended?.data?.tools), cost: (ended && costs.get(ended)) ?? null, activity: '', said: '', waitsFor: '', needsYou: false, seen: true,
      can: canOf({ key, kind, state, hasSession, mayStartAgain: mayRetry(key) }), ...over,
    }
  }
  const shown = await Promise.all(
    agents.jobs.map(async (agent) => {
      const job = byId.get(agent.id)
      if (!job) return row(agent.id, agent.kind, agent.state, true, { ...(agent.kind === 'herdr' ? { on: agent.subject, href: agent.href } : {}), ticket: agent.ticket || titles.get(agent.id)?.ticket || '', machine: nameOf.get(agent.machine ?? '') ?? null, startedAt: agent.startedAt, activity: agent.activity, needsYou: agent.needsYou })
      const key = `job:${job.id}`
      const elsewhere = agent.continuedIn
      const machine = await machineOfProject(job.ticket)
      const others = jobs.filter((other) => other.ticket === job.ticket && other.state === 'running').map(jobRef)
      return row(key, `job:${job.kind}`, agent.state, agent.hasSession, {
        what: jobRef(job).what,
        ...aboutOf(job),
        ticket: job.ticket,
        by: job.by,
        machine: nameOf.get(agent.machine ?? '') ?? nameOf.get(job.machine ?? '') ?? machine.name,
        startedAt: agent.startedAt,
        finishedAt: agent.finishedAt,
        activity: agent.activity,
        said: agent.failure || agent.summary,
        waitsFor: agent.state === 'queued' ? waitsForText(jobRef(job), others, MAX_PARALLEL, { name: machine.name, down: down.has(machine.id) }) : '',
        needsYou: agent.needsYou,
        seen: agent.seen,
        href: elsewhere?.href ?? `?project=${job.ticket}`,
        ...(elsewhere ? { can: { open: false, message: false, stop: false, retry: false } } : {}),
      })
    }),
  )
  const listed = new Set(shown.map((run) => run.id))
  const queued = queuedKeys().flatMap((key) => {
    const entry = queuedRun(key)
    return entry ? [row(`queued:${key}`, entry.request.kind, 'queued', true, { ...describe(key, entry.request.kind), machine: machineOf(hostOfPr(refOf(key))), waitsFor: 'starts when the run on this pull request ends' })] : []
  })
  const ended = [...facts]
    .filter(([key, { finished }]) => finished && !key.startsWith('job:') && !listed.has(key))
    .slice(0, MAX_FINISHED)
    .map(([key, { finished }]) => {
      const run = currentRun(key)
      const how = finished?.data?.status === 'done' ? 'done' : runEnd('error', run?.result ?? null) === 'stopped-by-you' ? 'stopped' : 'failed'
      const took = number(finished?.data?.ms) ?? 0
      return row(key, String(finished?.data?.kind ?? ''), how, true, { startedAt: finished ? new Date(Date.parse(finished.at) - took).toISOString() : null, said: how === 'failed' ? (run?.result ?? '').split('\n')[0].slice(0, 240) : '' })
    })
  return [...shown, ...queued, ...ended]
}

const isMergeQueue = (followUp: unknown) => (followUp as { type?: unknown } | undefined)?.type === 'merge-fix'
const mayRetry = (key: string) => {
  const asked = askedLast(key)
  return asked !== null && !isMergeQueue(asked.followUp)
}

const startOfDay = (now: number) => {
  const date = new Date(now)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

const loadActivity = async () => {
  const now = Date.now()
  const runs = await listRuns()
  const midnight = startOfDay(now)
  const cost = [...runCosts(await events.all())].reduce((sum, [event, added]) => sum + (Date.parse(event.at) >= midnight ? added : 0), 0)
  const byItself = (await allJobs()).filter((job) => job.by === 'app' && job.startedAt !== null && Date.parse(job.startedAt) >= midnight).length
  return { runs, today: { cost, byItself }, ci: ciNow() }
}

const loadRun = async (id: string) => {
  const run = (await listRuns()).find((candidate) => candidate.id === id) ?? null
  const kept = currentRun(id)
  const place = placeOfRun(id)
  // The lines of a run are gone after a restart of the app, its answer is not.
  const job = place.type === 'job' ? (await allJobs()).find((candidate) => candidate.id === place.id) : undefined
  const answer = !kept ? (job?.answer ?? '') : ''
  if (!run && !kept && !answer && job?.kind !== 'devtest') throw new HttpError(404, 'This run is no longer kept')
  const waiting = place.type === 'job' ? await waitingMessageOf(place.id) : place.type === 'pr' ? ((await readMessages())[id]?.text ?? null) : place.type === 'work' && !place.team ? ((await loadWork(place.id)).queued ?? []).map((message) => message.text).join('\n\n') || null : null
  const lines = answer ? [{ seq: 0, t: 'text' as const, text: answer }] : (kept?.events ?? []).filter((event) => event.t === 'tool' || event.t === 'text')
  const steps = place.type === 'job' ? await jobSteps(place.id) : null
  return { run, lines: lines.slice(-MAX_LINES), earlier: Math.max(0, lines.length - MAX_LINES), result: kept?.status === 'error' ? kept.result : null, waiting, steps, lastAt: kept?.lastAt ?? null, latest: latestUpdate(kept?.events ?? []), devtest: job?.kind === 'devtest' && job.state === 'done' ? { result: job.result ?? null, answer: job.answer ?? '' } : null }
}

// Every turn of the session, read from the machine. The run itself keeps only its last turn.
const MAX_SESSION = 400
const loadSession = async (id: string) => {
  const place = placeOfRun(id)
  if (place.type === 'job') return agentTranscript(place.id)
  if (place.type !== 'pr') throw new HttpError(409, 'The whole session is on its own page')
  const { target, ref } = await prSession(id)
  return readTranscript(target.cwd, target.sessionId, MAX_SESSION, hostOfPr(ref))
}

const requireId = (body: Record<string, unknown>): string => {
  if (typeof body.id !== 'string' || body.id.length > 300) throw new HttpError(400, 'Which run?')
  return body.id
}

const stop = async (id: string): Promise<void> => {
  const place = placeOfRun(id)
  if (place.type === 'herdr') throw new HttpError(409, 'Stop this session in herdr')
  if (place.type === 'job') {
    const job = (await allJobs()).find((candidate) => candidate.id === place.id)
    if (!job) throw new HttpError(404, 'No such job')
    await stopJob(job.ticket, { id: place.id })
  } else if (place.type === 'work') await stopWork(place.id, place.team)
  else if (place.type === 'feature') await stopOrchestrator(place.ticket)
  else stopRun(id)
}

const retry = async (id: string): Promise<void> => {
  const place = placeOfRun(id)
  if (place.type === 'job') return void (await retryAgent({ id: place.id }))
  const asked = askedLast(id)
  if (place.type !== 'pr' || !asked || !mayRetry(id)) throw new HttpError(409, 'Start this one again from its own page')
  if (currentRun(id)?.status === 'running') throw new HttpError(409, 'It is working already')
  startRun(id, { ...asked.request, resume: true }, asked.onFinish, asked.followUp)
}

const message = async (id: string, text: string): Promise<{ waits: boolean }> => {
  const place = placeOfRun(id)
  const busy = currentRun(id)?.status === 'running'
  if (place.type === 'job') await messageAgent({ id: place.id, text, queue: true })
  else if (place.type === 'work' && !place.team) await runStep(place.id, { step: 'ask', text, queue: true })
  else if (place.type === 'feature') await runOrchestrator(place.ticket, { text })
  else if (place.type === 'pr') await (busy ? addPrMessage(id, text) : sendToPr(id, text))
  else throw new HttpError(409, 'This run takes no messages')
  return { waits: busy }
}

const takeBack = async (id: string): Promise<{ text: string | null }> => {
  const place = placeOfRun(id)
  if (place.type === 'job') return { text: await takeWaitingMessage(place.id) }
  if (place.type === 'pr') return { text: await takePrMessage(id) }
  if (place.type !== 'work') return { text: null }
  const waiting = (await loadWork(place.id)).queued ?? []
  for (const { at } of waiting) await unqueueMessage(place.id, { at })
  return { text: waiting.map((entry) => entry.text).join('\n\n') || null }
}

/* ---------- watching and machines ---------- */

const loadWatching = async () => {
  const [{ projects }, daily, jobs, waits] = await Promise.all([readProjects(), dailyRuns(), allJobs(), listWaits()])
  const states = await Promise.all(projects.map(async ({ ticket }) => ({ ticket, ...(await automationState(ticket)) })))
  const last = (ticket: string, kind: string) => jobs.filter((job) => job.ticket === ticket && job.kind === kind).at(-1)
  const checks = states.flatMap(({ ticket, settings, done }) =>
    DAILY.flatMap(({ kind, hours, needsChannel }): DailyRow[] => {
      const run = last(ticket, kind)
      const on = !done && settings.auto && (!needsChannel || settings.readChannels.length > 0)
      if ((kind !== 'spec-sync' && kind !== 'improvements') || (!on && !run)) return []
      return [{ kind, ticket, hours, lastAt: run?.startedAt ?? daily[ticket]?.[kind] ?? null, said: run ? jobSummary(run) : '', on }]
    }),
  )
  return { rollouts: states.flatMap((state) => state.rollouts).filter((rollout) => rollout.hidden !== true && !(rollout.state === 'on-demo' && rollout.dismissed)), waits: waits.waits, waitsError: waits.error, daily: checks }
}

const workByMachine = async (): Promise<Map<string, string[]>> => {
  const [stored, hub, { items }] = await Promise.all([placements(), shownHub().catch(() => null), listWork()])
  return workOnMachines(hub?.projects ?? [], items, { ...stored, usual: DEFAULT_MACHINE })
}

const loadMachines = async (fresh: boolean): Promise<{ machines: MachineRow[] }> => {
  const [machines, loads, investigations, work, vpns] = await Promise.all([allMachines(), fresh ? machineLoads(REPO, true).then((found) => found.loads) : shownLoads(REPO), investigationMachine(), workByMachine(), readVpnStates()])
  const claude = await sessionsByMachine(loads.filter((load) => load.reachable)).catch((error: unknown) => {
    console.error('[pr-review] the Claude sessions of the machines could not be matched', error)
    return new Map<string, SessionRow[]>()
  })
  const isSomeDown = loads.some((load) => !load.reachable)
  const best = isSomeDown ? recommendMachine(loads) : null
  return {
    machines: machines.flatMap((machine): MachineRow[] => {
      const load = loads.find((candidate) => candidate.id === machine.id)
      const vpnState = vpnStateOf(machine, vpns)
      const vpn = vpnState ? { vpn: { up: vpnState.up, since: vpnState.since } } : {}
      if (!load) return [{ ...vpn,  id: machine.id, name: machine.name, checking: true, reachable: true, problem: '', downSince: null, cpu: null, freeMemGb: null, freeDiskGb: null, sessions: 0, forInvestigations: investigations?.id === machine.id, waits: work.get(machine.id) ?? [], takesNew: false }]
      const gb = (bytes: number | null) => (load.reachable && bytes !== null ? Math.round(bytes / GB) : null)
      return [{ ...vpn, id: machine.id, name: machine.name, reachable: load.reachable, problem: load.reachable ? load.problems.join('; ') : plainSshReason(load.problems.join('; ')), downSince: load.downSince ?? null, cpu: load.reachable ? cpuBusy(load) : null, freeMemGb: gb(load.freeMemBytes), freeDiskGb: gb(load.freeDiskBytes), sessions: load.sessions, claude: claude.get(machine.id) ?? [], forInvestigations: investigations?.id === machine.id, waits: work.get(machine.id) ?? [], takesNew: machine.id === best }]
    }),
  }
}

const answer = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  const what = `${method} ${url.pathname}`
  if (what === 'GET /activity') return loadActivity()
  if (what === 'GET /activity/run') return loadRun(url.searchParams.get('id') ?? '')
  if (what === 'GET /activity/session') return loadSession(url.searchParams.get('id') ?? '')
  if (what === 'GET /activity/watching') return loadWatching()
  if (what === 'GET /activity/machines') return loadMachines(url.searchParams.get('fresh') === '1')
  if (method !== 'POST') throw new HttpError(404, 'Unknown activity route')
  const sent = await body()
  const id = requireId(sent)
  if (what === 'POST /activity/stop') return stop(id).then(() => ({ ok: true }))
  if (what === 'POST /activity/retry') return retry(id).then(() => ({ ok: true }))
  if (what === 'POST /activity/take-back') return takeBack(id)
  if (what === 'POST /activity/message') {
    const text = typeof sent.text === 'string' ? sent.text.trim().slice(0, MAX_MESSAGE) : ''
    if (!text) throw new HttpError(400, 'Write a message first')
    return message(id, text)
  }
  if (what === 'POST /activity/seen') {
    const place = placeOfRun(id)
    if (place.type === 'job') await markJobSeen(place.id)
    return { ok: true }
  }
  throw new HttpError(404, 'Unknown activity route')
}

// The reason of a machine or of Linear is what the person needs to read, not "unexpected server error".
export const activityRoute: typeof answer = (method, url, body) =>
  answer(method, url, body).catch((error: unknown) => {
    throw error instanceof HttpError ? error : new HttpError(502, error instanceof Error ? error.message : String(error))
  })
