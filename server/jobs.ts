import { isFeatureDevtest } from '../src/factory/itemWorld.ts'
import { fixedSinceLastTest } from './devtestMarks.ts'
import { activityWords } from '../src/lib/plainRun.ts'
import { registerTimer } from './timers.ts'
import { events } from './events.ts'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { automationState, fixSeenOnDemo, pollProject, setSwitch } from './automation.ts'
import { giveTable, isPaused, mayStart, noteRun, policyOfProject, readAutopilot } from './autopilot.ts'
import { currentRun, type OnFinish, startRun, stopRun } from './claude.ts'
import { opensUnknownPr } from '../src/factory/outsidePrs.ts'
import { hubNow, loadHub, qaCreatorIds, readProjects } from './hub.ts'
import { afterImprovementJob, knownImprovements } from './improvements.ts'
import { isDown, type Machine, machineById, machineOfProject } from './machines.ts'
import { placeDatabaseWork, withVpnReason } from './vpn.ts'
import { needsDatabase } from '../src/hub/vpn.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { videoToolOn } from './previewVideo.ts'
import { readTranscript, repoRoot, syncTool } from './vm.ts'
import { jobWrite } from '../src/factory/activity/jobWrites.ts'
import { devtestBadges, isTestRepo, mediaDirOf } from '../src/hub/devtest.ts'
import { copyMedia } from './media.ts'
import { trackedEscalations, withEscalationLabel } from './trackedPrs.ts'
import { actionOfJob } from '../src/factory/autopilotWork.ts'
import { type ActionId, decide } from '../src/factory/autopilot.ts'
import type { ServerNotice } from '../src/hub/automation.ts'
import { keptJobs } from '../src/hub/keptJobs.ts'
import { reachedFromResult, reachedSteps, stepsView } from '../src/hub/agentSteps.ts'
import { E2E_REPO, type E2eKind, e2eInputProblem, e2ePrOf, e2eSlug, e2eSubject, filedBugsOf, isE2eKind, mayStartE2e, parseE2eRun, parseE2eShip, prNumberOf, shipComment, shipRequest } from '../src/hub/featureE2e.ts'
import { attachPr } from './attachedPrs.ts'
import { designOnMachine } from './work.ts'
import { e2eReadiness, machineForE2e, prepareE2e } from './featureE2e.ts'
import { askSteps, DAILY, dueAtHours, followUps, type Job, JOB_TITLE, type JobKind, jobPrompt, type JobRequest, jobSummary, laterSteps, keepsSession, laneOf, monitorDue, nextToStart, usesDemo, needsYou, parseJobResult, postedQuestions, failureLine, retryPrompt, rewritePrompt, keepStateOf, moveTargetOf } from '../src/hub/jobs.ts'
import { ownerName } from '../src/lib/owner.ts'

const FILE = path.join(DATA_DIR, 'jobs.json')
const TICK_MS = 60_000
const MAX_JOBS = 400
const MAX_ANSWER = 60_000
const DEFAULT_REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const DEMO_TOOL = path.resolve('demo-tools', 'anchor-demo.mjs')

interface BugSession {
  sessionId: string
  cwd: string
  // Missing on sessions saved before jobs could run off the project's machine: those are on it.
  machine?: string
}

interface Stored {
  jobs: Job[]
  daily: Record<string, Record<string, string>>
  sessions: Record<string, BugSession>
}

const sessionKey = (job: Pick<Job, 'ticket' | 'kind' | 'subject' | 'input'>) => `${job.ticket}:${laneOf(job)}`

export interface FixedPr {
  ticket: string
  prUrl: string
  worktree: string
  sessionId: string
  cwd: string
  machine?: string
}

let adoptFix: (fixed: FixedPr) => Promise<void> = async () => undefined
export const onFixOpenedPr = (adopt: (fixed: FixedPr) => Promise<void>) => {
  adoptFix = adopt
}

const read = async (): Promise<Stored> => {
  const stored = (await readJson(FILE)) as Partial<Stored> | null
  return { jobs: stored?.jobs ?? [], daily: stored?.daily ?? {}, sessions: stored?.sessions ?? {} }
}

let writing: Promise<unknown> = Promise.resolve()
const change = (apply: (stored: Stored) => Stored): Promise<Stored> => {
  const next = writing.then(async () => {
    const stored = apply(await read())
    const kept = { ...stored, jobs: keptJobs(stored.jobs, MAX_JOBS) }
    await writeJson(FILE, kept)
    return kept
  })
  writing = next.catch(() => undefined)
  return next
}

const changeJob = (id: string, apply: (job: Job) => Job) => change((stored) => ({ ...stored, jobs: stored.jobs.map((job) => (job.id === id ? apply(job) : job)) }))

// Only one of two callers that saw the same job gets it.
const takeJob = async (id: string, isFree: (job: Job) => boolean, apply: (job: Job) => Job): Promise<Stored | null> => {
  let taken = false
  const stored = await changeJob(id, (job) => {
    taken = isFree(job)
    return taken ? apply(job) : job
  })
  return taken ? stored : null
}

const jobKey = (id: string) => `job:${id}`

// Where the job ran: the project's machine, unless it had to go elsewhere (its VPN was down).
const machineOfJob = async (job: Pick<Job, 'ticket' | 'machine'>): Promise<Machine> => (job.machine ? await machineById(job.machine) : null) ?? machineOfProject(job.ticket)

export const jobTexts = (id: string): string[] => runTexts(id)

const runTexts = (id: string): string[] => (currentRun(jobKey(id))?.events ?? []).filter((event) => event.t === 'text').map((event) => event.text)

const reachedOf = (job: Job): Record<string, string> => (job.state === 'running' ? reachedSteps(runTexts(job.id)) : { ...reachedFromResult(job.result), ...(job.reached ?? {}) })

const RUN_ACTIVITY = 140

const lastActivity = (id: string): string => {
  const events = currentRun(jobKey(id))?.events ?? []
  const last = events.filter((event) => event.t === 'tool' || event.t === 'text').at(-1)
  return last ? activityWords(last).replace(/\s+/g, ' ').trim().slice(0, RUN_ACTIVITY) : ''
}

const withProgress = (job: Job) => ({ ...job, steps: stepsView(job.kind, reachedOf(job), job.stopped ? 'failed' : job.state) })

export const jobSteps = async (id: string) => {
  const job = (await read()).jobs.find((candidate) => candidate.id === id)
  return job ? withProgress(job).steps : null
}

const KINDS = new Set<string>(Object.keys(JOB_TITLE))

export const addJob = async (ticket: string, request: JobRequest, by: Job['by'], action?: ActionId): Promise<Job | null> => {
  // A feature E2E job starts only from the owner's click: nothing the app does by itself may add one.
  if (isE2eKind(request.kind) && !mayStartE2e(by)) {
    console.warn(`[pr-review] refused to add ${request.kind} for ${ticket}: it starts only from your click`)
    return null
  }
  let added: Job | null = null
  await change((stored) => {
    const waiting = request.kind !== 'chat' && stored.jobs.find((job) => job.ticket === ticket && job.kind === request.kind && job.subject === request.subject && (job.state === 'queued' || job.state === 'running'))
    if (waiting) {
      if (by !== 'you' || waiting.by === 'you' || waiting.state !== 'queued') return stored
      const yours: Job = { ...waiting, by, input: { ...waiting.input, ...request.input } }
      added = yours
      return { ...stored, jobs: stored.jobs.map((job) => (job === waiting ? yours : job)) }
    }
    const job: Job = { id: randomUUID(), ticket, kind: request.kind, subject: request.subject, input: request.input, state: 'queued', by, createdAt: new Date().toISOString(), startedAt: null, finishedAt: null, result: null, answer: null, seen: false, ...(action ? { action } : {}) }
    added = job
    return { ...stored, jobs: [...stored.jobs, job] }
  })
  return added
}

interface JobFollowUp {
  type: 'job'
  id: string
}

export const isJobFollowUp = (value: unknown): value is JobFollowUp => {
  const followUp = value as Partial<JobFollowUp> | null
  return typeof followUp === 'object' && followUp !== null && followUp.type === 'job' && typeof followUp.id === 'string'
}

let afterOne: (id: string) => Promise<void> = async () => undefined
let afterAsked: (ticket: string, asked: { question: string; thread: string }[]) => Promise<unknown> = async () => undefined
export const onQuestionsPosted = (hook: typeof afterAsked) => {
  afterAsked = hook
}
let eachMinute: (ticket: string) => Promise<void> = async () => undefined
export const onAutopilot = (hooks: { finished: typeof afterOne; tick: typeof eachMinute }) => {
  afterOne = hooks.finished
  eachMinute = hooks.tick
}

export const changeResult = (id: string, apply: (result: Record<string, unknown>) => Record<string, unknown>) => changeJob(id, (job) => ({ ...job, result: apply(job.result ?? {}) }))

const withPlannedMoves = async (id: string): Promise<Job | undefined> => {
  const job = (await read()).jobs.find((candidate) => candidate.id === id)
  if (job?.kind !== 'verify' || job.state !== 'done' || typeof job.result?.fixed !== 'boolean') return job
  const planned = await plannedMovesOf(job).catch(() => ({ canMove: [] }))
  const stored = await changeResult(id, (result) => ({ ...result, ...planned }))
  return stored.jobs.find((candidate) => candidate.id === id)
}

// A job says it is done before its follow-ups are written. Tests that write the files themselves wait for the rest here.
const finishing = new Set<Promise<void>>()
export const jobsAtRest = async (): Promise<void> => {
  while (finishing.size > 0) await Promise.all(finishing)
  await writing
}

export const afterJob =
  ({ id }: JobFollowUp): OnFinish =>
  (status, result) => {
    const work = (async () => {
      const reached = reachedSteps(runTexts(id))
      const ran = (await read()).jobs.find((candidate) => candidate.id === id)
      const said = status === 'done' || !ran ? result : await withVpnReason(await machineOfJob(ran), result)
      await changeJob(id, (job) => ({ ...job, reached, state: status === 'done' ? 'done' : 'failed', finishedAt: new Date().toISOString(), answer: job.stopped ? 'Stopped by you before it finished.' : said.slice(0, MAX_ANSWER), result: status === 'done' && !job.stopped ? parseJobResult(result) : null }))
      const job = await withPlannedMoves(id)
      if (!job) return
      const write = jobWrite(job)
      events.note({ type: `job.${job.state}`, by: job.by, ticket: job.ticket, text: `${JOB_TITLE[job.kind]} · ${job.subject}: ${jobSummary(job)}`.slice(0, 400), where: write.where, url: write.url, data: { job: job.id, kind: job.kind, ...(write.wrote ? { wrote: write.wrote } : {}), ...(write.fixed === undefined ? {} : { fixed: write.fixed }) } })
      const { sessionId, cwd } = job
      if (job.state === 'done' && keepsSession(job.kind) && sessionId && cwd) {
        await change((before) => ({ ...before, sessions: { ...before.sessions, [sessionKey(job)]: { sessionId, cwd, ...(job.machine ? { machine: job.machine } : {}) } } }))
        const prUrl = job.result?.prUrl
        const worktree = job.result?.worktree
        if ((job.kind === 'fix' || job.kind === 'build' || job.kind === 'implement' || job.kind === 'revert') && typeof prUrl === 'string' && prUrl && typeof worktree === 'string' && worktree) {
          await adoptFix({ ticket: job.ticket, prUrl, worktree, sessionId, cwd, ...(job.machine ? { machine: job.machine } : {}) }).catch((error: unknown) => console.error(`[pr-review] the session of job ${id} could not be attached to its pull request`, error))
        }
      }
      if (job.state === 'done' && opensUnknownPr(job, hubNow()?.projects ?? [])) void loadHub(true).catch((error: unknown) => console.error(`[pr-review] the pull request of job ${id} could not be read`, error))
      if (await sendWaitingMessage(job)) return
      if (job.state === 'done' && MEDIA_KINDS.has(job.kind)) {
        const machine = await machineOfJob(job)
        await copyMedia(job.id, machine.host).catch((error: unknown) => console.error(`[pr-review] the pictures of job ${id} could not be copied`, error))
      }
      await afterImprovementJob(job).catch((error: unknown) => console.error(`[pr-review] job ${id} could not update the improvement requests`, error))
      if (job.kind === 'e2e-run') await attachDraft(job.ticket, e2ePrOf(job)).catch((error: unknown) => console.error(`[pr-review] the draft of job ${id} could not be put on its project`, error))
      if (job.kind === 'e2e-ship' && job.state === 'done') await afterShip(job).catch((error: unknown) => console.error(`[pr-review] the suite of job ${id} could not be put on its project`, error))
      if (job.kind === 'ask' && job.state === 'done') await afterAsked(job.ticket, postedQuestions(job)).catch((error: unknown) => console.error(`[pr-review] the questions of ${job.ticket} could not be waited for`, error))
      if (job.kind === 'verify' && job.state === 'done') {
        if (job.result?.fixed === true && /^\d+$/.test(job.input.pr ?? '')) await fixSeenOnDemo(job.ticket, Number(job.input.pr))
        await pollProject(job.ticket)
      }
      await afterOne(job.id)
      await pump(job.ticket)
    })().catch((error: unknown) => console.error(`[pr-review] job ${id} could not be finished`, error))
    finishing.add(work)
    void work.finally(() => finishing.delete(work))
  }

// The decisions are read through the lead, which starts jobs itself, so they are loaded when they are needed. A test without them still runs.
const knownToTest = async (ticket: string, jobs: readonly Job[], prs: Parameters<typeof fixedSinceLastTest>[2]): Promise<Record<string, string>> => {
  try {
    const { decisionsTextOf } = await import('./decisionLog.ts')
    const [decided, fixed] = await Promise.all([decisionsTextOf(ticket), fixedSinceLastTest(ticket, jobs, prs)])
    return { decided, fixed }
  } catch (error) {
    console.error(`[pr-review] ${ticket}: the test on demo starts without what was decided before`, error)
    return {}
  }
}

// Being prepared: a design that is read first can take minutes, and such a job is not lost.
const preparing = new Set<string>()

const start = async (job: Job): Promise<void> => {
  const followUp: JobFollowUp = { type: 'job', id: job.id }
  const marked = await takeJob(job.id, (before) => before.state === 'queued', (before) => ({ ...before, state: 'running', startedAt: new Date().toISOString() }))
  if (!marked) return
  preparing.add(job.id)
  try {
    const e2e = isE2eKind(job.kind)
    const [project, { settings }] = await Promise.all([e2e ? machineForE2e(job.input.machine, job.ticket) : machineOfProject(job.ticket), automationState(job.ticket)])
    const { machine, note } = needsDatabase(job.kind) ? await placeDatabaseWork(project) : { machine: project, note: null }
    if (note) events.note({ type: 'job.placed', ticket: job.ticket, text: `${JOB_TITLE[job.kind]} · ${job.subject}: ${note}`.slice(0, 400), data: { job: job.id, kind: job.kind, machine: machine.id } })
    const onSameMachine = (where: string | undefined) => (where ?? project.id) === machine.id
    const hubProject = (await loadHub(false)).projects.find((project) => project.ticket === job.ticket)
    const repo = hubProject?.prs.find((pr) => !isTestRepo(pr.repo))?.repo ?? DEFAULT_REPO
    const cwd = (await repoRoot(repo, machine.host)).root
    if (!cwd) throw new Error(`the code of ${repo} is not on ${machine.name}`)
    const demoTool = usesDemo(job.kind) ? (await syncTool('anchor-demo.mjs', await readFile(DEMO_TOOL, 'utf8'), machine.host)).path : null
    const lane = keepsSession(job.kind) ? marked.sessions[sessionKey(job)] : undefined
    const known = lane && onSameMachine(lane.machine) ? lane : undefined
    const own = job.retryReason !== undefined && job.sessionId && job.cwd === cwd && onSameMachine(job.machine) ? { sessionId: job.sessionId, cwd } : undefined
    const kept = own ?? known
    const session = kept && kept.cwd === cwd ? { sessionId: kept.sessionId, resume: true } : { sessionId: randomUUID(), resume: false }
    await changeJob(job.id, (before) => ({ ...before, sessionId: session.sessionId, cwd, machine: machine.id }))
    const suite = e2e ? await e2eSetup(job, machine, hubProject?.title ?? '') : null
    const input = { ...job.input, mediaDir: mediaDirOf(job.id), ...(isFeatureDevtest(job) ? await knownToTest(job.ticket, marked.jobs, hubProject?.prs ?? []) : {}), ...(job.kind === 'improvements' ? { known: await knownImprovements(job.ticket) } : {}), ...(suite?.input ?? {}), ...(job.kind === 'release-draft' ? { media: picturesSoFar(marked.jobs, job) } : {}), ...(job.kind === 'preview-video' ? await videoToolOn(machine.host) : {}) }
    if (suite) await changeJob(job.id, (before) => ({ ...before, input: { ...before.input, ...suite.kept } }))
    const task = jobPrompt({ ...job, input }, settings, demoTool)
    const prompt = job.retryReason !== undefined ? retryPrompt(task, job.retryReason) : task
    if ((await findJob(job.id)).stopped) throw new Error('Stopped before Claude could start.')
    startRun(jobKey(job.id), { kind: `job:${job.kind}`, prompt, path: cwd, ...session, host: machine.host, ...(suite ? { e2eDir: suite.input.dir } : {}), ...(job.kind === 'preview-fix' ? { pushBranch: job.input.branch } : {}) }, afterJob(followUp), followUp)
  } catch (failure) {
    afterJob(followUp)('error', failure instanceof Error ? failure.message : String(failure), { id: '', kind: '', status: 'error', startedAt: '', finishedAt: null, sessionId: '', result: null, events: [] })
  } finally {
    preparing.delete(job.id)
  }
}

// The machine must be ready before an hour of work starts on it; then the ticket's worktree is made there.
const e2eSetup = async (job: Job, machine: Machine, title: string) => {
  const readiness = await e2eReadiness(machine.id, true)
  if (!readiness.ready) throw new Error(`${machine.name} is not ready for end-to-end tests: ${readiness.problems.join('; ')}`)
  const made = await prepareE2e(machine.host, job.ticket, job.input.branch || `qa/${e2eSlug(job.ticket, title)}`)
  const stopped = async () => (await findJob(job.id)).stopped === true
  const design = await designOnMachine(job.ticket, machine, { read: job.kind === 'e2e-run', stopped }).catch((error: unknown) => (console.error(`[pr-review] the design of ${job.ticket} could not be put on ${machine.name}`, error), null))
  return { input: { dir: made.dir, branch: made.branch, skill: readiness.command ?? '', ...(design ? { designDir: design.dir, designFiles: design.files.join(', '), designReadAt: design.readAt ?? '' } : {}) }, kept: { dir: made.dir, branch: made.branch, machine: machine.id } }
}

export const pump = async (ticket: string): Promise<void> => {
  const { jobs } = await read()
  const mine = jobs.filter((job) => job.ticket === ticket)
  const lost = mine.filter((job) => job.state === 'running' && !preparing.has(job.id) && currentRun(jobKey(job.id))?.status !== 'running' && Date.now() - Date.parse(job.startedAt ?? job.createdAt) > 2 * TICK_MS)
  for (const job of lost) await changeJob(job.id, (before) => (before.state === 'running' ? { ...before, state: 'failed', finishedAt: new Date().toISOString(), answer: before.answer ?? 'The answer of Claude was lost (the app restarted before it started, or the answer never arrived). Try again.' } : before))
  const skipped = new Set(lost.map((job) => job.id))
  // Read again before each one: preparing a run takes seconds, and meanwhile you can pause, or another caller can start the next.
  for (;;) {
    await dropUnwanted(ticket)
    const paused = await isPaused()
    const alive = (await read()).jobs.filter((job) => job.ticket === ticket && !skipped.has(job.id) && !(paused && job.by === 'app' && job.state === 'queued'))
    const [next] = nextToStart(alive)
    // It waits for its machine instead of failing there; a move to another machine starts it.
    if (!next || (await isDown(await machineOfProject(ticket)))) return
    skipped.add(next.id)
    await start(next)
  }
}

// What Autopilot queued before you switched it off, or before you changed the row, must not start after that. Set to Ask me, it comes back as a question.
const dropUnwanted = async (ticket: string): Promise<void> => {
  const isQueued = (job: Job) => job.ticket === ticket && job.state === 'queued' && job.by === 'app' && job.action !== undefined
  const queued = (await read()).jobs.filter(isQueued)
  if (queued.length === 0) return
  const [store, { settings }] = await Promise.all([readAutopilot(), automationState(ticket)])
  const context = { policy: { on: settings.auto, levels: policyOfProject(store, ticket).levels }, paused: false }
  const unwanted = new Set(queued.filter((job) => job.action && decide(job.action, context).do !== 'run').map((job) => job.id))
  if (unwanted.size === 0) return
  await change((stored) => ({ ...stored, jobs: stored.jobs.filter((job) => !(unwanted.has(job.id) && isQueued(job))) }))
  for (const job of queued.filter((one) => unwanted.has(one.id))) events.note({ type: 'job.dropped', by: 'app', ticket, text: `Not started any more: ${JOB_TITLE[job.kind]} · ${job.subject}`, data: { job: job.id, kind: job.kind } })
}

const plannedMovesOf = async (job: Job): Promise<Record<string, unknown>> => {
  const bugs = (job.input.bugs ?? '').split(/[\s,]+/).filter(Boolean)
  const project = (await loadHub(true)).projects.find((candidate) => candidate.ticket === job.ticket)
  if (!project || project.error) return { canMove: [], keep: 'The app could not read the ticket from Linear, so it does not know where it may move.' }
  const keep = job.input.hold ? `Another part is still open: ${job.input.hold}` : keepStateOf(bugs, Number(job.input.pr), withEscalationLabel(project.tickets, await trackedEscalations()), project.prs)
  if (keep) return { canMove: [], keep }
  const qa = await qaCreatorIds()
  return { canMove: bugs.map((ticket) => ({ ticket, to: moveTargetOf(project.tickets.find((candidate) => candidate.id === ticket)?.creatorId, qa) })) }
}

const scheduleFor = async (ticket: string, stored: Stored): Promise<void> => {
  const { settings, done } = await automationState(ticket)
  if (!settings.auto || (await mayStart(ticket, true, 'scan')).do !== 'run') return
  const scan = async (kind: JobKind) => {
    const job = await addJob(ticket, { kind, subject: ticket, input: {} }, 'app', 'scan')
    if (job) await noteRun({ project: ticket, action: 'scan', key: `scan:${job.id}`, run: jobKey(job.id), text: `Autopilot started: ${JOB_TITLE[kind]}` })
  }
  const monitored = stored.daily[ticket] ?? {}
  if (monitorDue(done, monitored['monitor:first'] ?? null, monitored.monitor ?? null, new Date())) {
    const now = new Date().toISOString()
    await change((before) => ({ ...before, daily: { ...before.daily, [ticket]: { ...before.daily[ticket], monitor: now, 'monitor:first': before.daily[ticket]?.['monitor:first'] ?? now } } }))
    await scan('monitor')
  }
  for (const daily of DAILY) {
    if (daily.needsChannel && settings.readChannels.length === 0) continue
    if (!dueAtHours(daily.hours, stored.daily[ticket]?.[daily.kind] ?? null, new Date())) continue
    await change((before) => ({ ...before, daily: { ...before.daily, [ticket]: { ...before.daily[ticket], [daily.kind]: new Date().toISOString() } } }))
    await scan(daily.kind)
  }
}

let ticking = false
const tick = async () => {
  if (ticking) return
  ticking = true
  try {
    const { projects } = await readProjects()
    const failed: string[] = []
    // One step or project that fails must not keep the others waiting; the timer still says that something is wrong.
    const quietly = (ticket: string, work: () => Promise<unknown>) =>
      work().catch((error: unknown) => {
        console.error(`[pr-review] jobs tick failed for ${ticket}`, error)
        failed.push(`${ticket}: ${error instanceof Error ? error.message : String(error)}`)
      })
    for (const { ticket } of projects) {
      await quietly(ticket, async () => {
        const table = await giveTable(ticket)
        if (table.added && !table.on) await setSwitch(ticket, false)
        await scheduleFor(ticket, await read())
        await eachMinute(ticket)
      })
      await quietly(ticket, () => pump(ticket))
    }
    if (failed.length > 0) throw new Error(failed.join(' · '))
  } finally {
    ticking = false
  }
}

registerTimer({ name: 'jobs', label: 'Work that waits for Claude', everyMs: TICK_MS, safety: 'outward', run: tick })


export const allJobs = async (): Promise<Job[]> => (await read()).jobs

export const listJobs = async (ticket: string) => {
  const { settings, holds } = await automationState(ticket)
  const { levels } = policyOfProject(await readAutopilot(), ticket)
  const byItself = (request: JobRequest) => {
    const action = settings.auto ? actionOfJob(request.kind) : null
    return action !== null && levels[action] === 'self'
  }
  const jobs = (await read()).jobs.filter((job) => job.ticket === ticket).slice(-200)
  return {
    jobs: jobs.map((job) => ({ ...withProgress(job), title: JOB_TITLE[job.kind], summary: jobSummary(job), needsYou: needsYou(job), next: [...followUps(job, { ...settings, auto: true }, holds).filter((request) => !byItself(request)), ...askSteps(job, settings), ...laterSteps(job)] })),
  }
}

const cleanInput = (value: unknown): Record<string, string> => {
  if (typeof value !== 'object' || value === null) return {}
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string').map(([key, text]) => [key.slice(0, 40), text.slice(0, 8000)]))
}

const AGENTS_FINISHED_MS = 24 * 60 * 60 * 1000

export const jobAgents = async () => {
  const now = Date.now()
  const jobs = (await read()).jobs.filter((job) => job.state === 'running' || job.state === 'queued' || (job.finishedAt !== null && now - Date.parse(job.finishedAt) < AGENTS_FINISHED_MS))
  return {
    jobs: jobs
      .map((job) => ({
        id: job.id,
        ticket: job.ticket,
        kind: job.kind,
        title: JOB_TITLE[job.kind],
        subject: job.input.title ?? job.input.bug ?? job.subject,
        state: job.stopped ? ('stopped' as const) : job.state,
        createdAt: job.createdAt,
        startedAt: job.startedAt,
        finishedAt: job.finishedAt,
        steps: withProgress(job).steps,
        reached: reachedOf(job),
        activity: job.state === 'running' ? lastActivity(job.id) : '',
        summary: job.state === 'done' || job.state === 'failed' ? jobSummary(job) : '',
        prUrl: typeof job.result?.prUrl === 'string' ? job.result.prUrl : null,
        hasSession: Boolean(job.sessionId && job.cwd),
        sessionId: job.sessionId ?? null,
        failure: job.state === 'failed' && !job.stopped ? failureLine(job.answer) : '',
        seen: job.seen,
        needsYou: needsYou(job),
        href: `?agent=${encodeURIComponent(job.id)}`,
      }))
      .reverse(),
  }
}

export const findJob = async (id: string): Promise<Job> => {
  const job = (await read()).jobs.find((candidate) => candidate.id === id)
  if (!job) throw new HttpError(404, 'This work does not exist any more. Reload the page.')
  return job
}

export const retryAgent = async (body: Record<string, unknown>) => {
  const job = await findJob(typeof body.id === 'string' ? body.id : '')
  if (job.state !== 'failed') throw new HttpError(409, 'Only work that failed or stopped can start again')
  const reason = job.stopped ? `${ownerName()} stopped it.` : failureLine(job.answer)
  await changeJob(job.id, (before) => ({ ...before, state: 'queued', by: 'you', retryReason: reason, startedAt: null, finishedAt: null, result: null, answer: null, seen: false, stopped: false, reached: {} }))
  await pump(job.ticket)
  return { ok: true }
}

const MEDIA_KINDS = new Set<string>(['devtest', 'verify', 'investigate', 'fix', 'e2e-run', 'preview-test', 'preview-video', 'release-draft'])

// The folders with the pictures of a project's finished tests, newest first, as the machine names them.
const picturesSoFar = (jobs: readonly Job[], job: Job): string =>
  jobs
    .filter((one) => one.ticket === job.ticket && one.id !== job.id && one.state === 'done' && MEDIA_KINDS.has(one.kind))
    .slice(-12)
    .reverse()
    .map((one) => `- ${mediaDirOf(one.id)} (${JOB_TITLE[one.kind]}, ${one.finishedAt?.slice(0, 10) ?? ''})`)
    .join('\n')

// The suite's draft shows on its project, also when the run failed after it opened one.
const attachDraft = async (ticket: string, prUrl: string): Promise<void> => {
  if (prUrl) await attachPr({ pr: `${E2E_REPO}#${prNumberOf(prUrl)}`, ticket })
}

// The comment you ticked at gate C goes to the ticket job, from your click.
const afterShip = async (job: Job): Promise<void> => {
  const ship = parseE2eShip(job.result)
  if (!ship?.prUrl) return
  await attachDraft(job.ticket, ship.prUrl)
  if (job.input.comment !== 'yes') return
  const stored = (await read()).jobs
  const run = stored.findLast((candidate) => candidate.ticket === job.ticket && candidate.kind === 'e2e-run' && candidate.state === 'done')
  const report = run ? parseE2eRun(run.result) : null
  const body = shipComment(ship, run ? filedBugsOf(run, stored) : [], { cases: report?.cases.length ?? 0, passed: report?.passed ?? 0, ciUrl: report?.ciUrl ?? '' })
  await addJob(job.ticket, shipRequest(job.ticket, body), 'you')
}

// The page sends what it filled in; the machine is picked here when the run starts, and later jobs keep the run's.
const START_KEYS = ['target', 'why', 'prs']
const BROWSER_KEYS: Record<string, string[]> = { 'e2e-run': [...START_KEYS, 'from', 'answers'], 'e2e-ship': ['from', 'pr', 'ci', 'comment'] }
const picked = (input: Record<string, string>, keys: readonly string[]) => Object.fromEntries(Object.entries(input).filter(([key]) => keys.includes(key)))

// What the job goes on from is read here, never taken from the page: the run's target, PRs, machine and branch, and which bugs you filed.
const e2eRequest = async (ticket: string, kind: E2eKind, given: Record<string, string>): Promise<JobRequest> => {
  const jobs = (await read()).jobs.filter((job) => job.ticket === ticket)
  if (jobs.some((job) => isE2eKind(job.kind) && (job.state === 'queued' || job.state === 'running'))) throw new HttpError(409, 'Claude still works on the end-to-end tests of this project')
  const asked = picked(given, BROWSER_KEYS[kind] ?? [])
  const from = asked.from ? jobs.find((job) => job.id === asked.from && job.kind === 'e2e-run' && job.state === 'done') : undefined
  if (asked.from && !from) throw new HttpError(409, 'The test this goes on from is not finished')
  if (kind === 'e2e-ship' && !from) throw new HttpError(409, 'Finishing goes on from finished tests')
  const input = { ...asked, ...(from ? picked(from.input, [...START_KEYS, 'machine', 'branch']) : {}) }
  const shipped: Record<string, string> = kind === 'e2e-ship' && from ? { filed: filedBugsOf(from, jobs).map((bug) => `${bug.tc} ${bug.id}`).join(', '), dropped: (from.dismissed ?? []).join('; '), ciUrl: parseE2eRun(from.result)?.ciUrl ?? '' } : {}
  const prUrl = kind === 'e2e-ship' && from ? e2ePrOf(from) : ''
  const full = { ...input, ...shipped, ...(prUrl ? { prUrl, pr: 'yes' } : {}) }
  const problem = e2eInputProblem(kind, full)
  if (problem) throw new HttpError(400, problem)
  return { kind, subject: e2eSubject(ticket), input: full }
}

const MAX_MESSAGE = 8000
const AFTER_MESSAGE = 'When this finishes the task you were given in this conversation, end with the same one line of JSON it asked for.'

const continueJob = async (job: Job, prompt: string) => {
  if (job.state === 'running' || job.state === 'queued') throw new HttpError(409, 'It is still working; wait until it stops')
  if (!job.sessionId || !job.cwd) throw new HttpError(409, 'Claude has no conversation about this to continue')
  const machine = await machineOfJob(job)
  const followUp: JobFollowUp = { type: 'job', id: job.id }
  const taken = await takeJob(job.id, (before) => before.state !== 'running' && before.state !== 'queued', (before) => ({ ...before, state: 'running', by: 'you', startedAt: new Date().toISOString(), finishedAt: null, stopped: false, seen: false }))
  if (!taken) throw new HttpError(409, 'It is still working; wait until it stops')
  startRun(jobKey(job.id), { kind: `job:${job.kind}`, prompt, path: job.cwd, sessionId: job.sessionId, resume: true, host: machine.host }, afterJob(followUp), followUp)
  return { ok: true }
}

const STOP_WAIT_MS = 10_000

// The machine of the project changed: what runs on the old one starts again on the new one, told that it was cut off.
export const restartJobs = async (ticket: string, why: string): Promise<string[]> => {
  const running = (await read()).jobs.filter((job) => job.ticket === ticket && job.state === 'running')
  for (const job of running) {
    stopRun(jobKey(job.id))
    for (let waited = 0; waited < STOP_WAIT_MS && (await findJob(job.id)).state === 'running'; waited += 200) await new Promise((resolve) => setTimeout(resolve, 200))
    await changeJob(job.id, (before) => ({ ...before, state: 'queued', retryReason: why, startedAt: null, finishedAt: null, result: null, answer: null, seen: false, stopped: false, reached: {}, sessionId: undefined, cwd: undefined, machine: undefined }))
  }
  await change((before) => ({ ...before, sessions: Object.fromEntries(Object.entries(before.sessions).filter(([key]) => !key.startsWith(`${ticket}:`))) }))
  void pump(ticket).catch((error: unknown) => console.error(`[pr-review] jobs of ${ticket} could not be started`, error))
  return running.flatMap((job) => (job.sessionId ? [job.sessionId] : []))
}

export const rewriteReport = async (body: Record<string, unknown>) => {
  const job = await findJob(typeof body.id === 'string' ? body.id : '')
  if (job.kind !== 'devtest' || job.state !== 'done') throw new HttpError(409, 'Only the report of a finished test on demo can be written again')
  return continueJob(job, rewritePrompt(mediaDirOf(job.id)))
}

const messagePrompt = (text: string) => `Message from ${ownerName()}:\n${text}\n\n${AFTER_MESSAGE}`

const sendWaitingMessage = async (job: Job): Promise<boolean> => {
  if (!job.waitingMessage || job.stopped || !job.sessionId || !job.cwd) return false
  const text = job.waitingMessage
  await changeJob(job.id, (before) => ({ ...before, waitingMessage: null }))
  try {
    await continueJob(job, messagePrompt(text))
    return true
  } catch (error) {
    await changeJob(job.id, (before) => ({ ...before, waitingMessage: text }))
    console.error(`[pr-review] the waiting message of job ${job.id} could not be sent`, error)
    return false
  }
}

export const waitingMessageOf = async (id: string): Promise<string | null> => (await findJob(id)).waitingMessage ?? null

export const takeWaitingMessage = async (id: string): Promise<string | null> => {
  const { waitingMessage = null } = await findJob(id)
  await changeJob(id, (before) => ({ ...before, waitingMessage: null }))
  return waitingMessage
}

export const messageAgent = async (body: Record<string, unknown>) => {
  const job = await findJob(typeof body.id === 'string' ? body.id : '')
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, MAX_MESSAGE) : ''
  if (!text) throw new HttpError(400, 'Write a message first')
  if (body.queue === true && job.state === 'running') {
    await changeJob(job.id, (before) => ({ ...before, waitingMessage: [before.waitingMessage, text].filter(Boolean).join('\n\n') }))
    return { ok: true, waits: true }
  }
  return continueJob(job, messagePrompt(text))
}

const AGENT_TRANSCRIPT = 400

export const agentTranscript = async (id: string) => {
  const job = await findJob(id)
  if (!job.sessionId || !job.cwd) throw new HttpError(409, 'Claude has no conversation about this yet')
  const machine = await machineOfJob(job)
  return readTranscript(job.cwd, job.sessionId, AGENT_TRANSCRIPT, machine.host)
}

// clicked: the request came from a button on a page. Server code that asks for a job (the orchestrator, a refix) never starts a feature E2E job.
export const requestJob = async (ticket: string, body: Record<string, unknown>, clicked = false) => {
  if (typeof body.kind !== 'string' || !KINDS.has(body.kind)) throw new HttpError(400, 'The app does not know this kind of work. Reload the page.')
  if (isE2eKind(body.kind)) {
    if (!clicked) throw new HttpError(403, 'End-to-end tests start only from your click')
    const request = await e2eRequest(ticket, body.kind, cleanInput(body.input))
    await addJob(ticket, request, 'you')
    // Going on from a gate answers it.
    if (request.input.from) await markJobSeen(request.input.from)
    void pump(ticket).catch((error: unknown) => console.error(`[pr-review] jobs of ${ticket} could not be started`, error))
    return listJobs(ticket)
  }
  const subject = typeof body.subject === 'string' && body.subject.trim() ? body.subject.trim().slice(0, 120) : ticket
  await addJob(ticket, { kind: body.kind as JobKind, subject, input: { ...cleanInput(body.input), ...(body.kind === 'verify' ? { asked: 'you' } : {}) } }, 'you')
  void pump(ticket).catch((error: unknown) => console.error(`[pr-review] jobs of ${ticket} could not be started`, error))
  return listJobs(ticket)
}

export const markJobSeen = async (id: string) => {
  const stored = await changeJob(id, (job) => ({ ...job, seen: true }))
  return stored.jobs.find((job) => job.id === id)?.ticket ?? null
}

export const stopJob = async (ticket: string, body: Record<string, unknown>) => {
  const id = typeof body.id === 'string' ? body.id : ''
  const job = (await read()).jobs.find((candidate) => candidate.id === id && candidate.ticket === ticket)
  if (!job) throw new HttpError(404, 'This work does not exist any more. Reload the page.')
  if (job.state === 'queued') await changeJob(id, (before) => ({ ...before, state: 'failed', finishedAt: new Date().toISOString(), answer: 'Removed before it started.', seen: true, stopped: true }))
  else {
    await changeJob(id, (before) => ({ ...before, stopped: true }))
    stopRun(jobKey(id))
  }
  return listJobs(ticket)
}

export const dismissBug = async (ticket: string, body: Record<string, unknown>) => {
  const id = typeof body.id === 'string' ? body.id : ''
  const title = typeof body.title === 'string' ? body.title.slice(0, 400) : ''
  const job = (await read()).jobs.find((candidate) => candidate.id === id && candidate.ticket === ticket && (candidate.kind === 'devtest' || candidate.kind === 'e2e-run'))
  if (!job || !title) throw new HttpError(404, 'This test or bug does not exist any more. Reload the page.')
  await changeJob(id, (before) => ({ ...before, dismissed: [...new Set([...(before.dismissed ?? []), title])] }))
  return listJobs(ticket)
}

export const devtestStates = async () => devtestBadges((await read()).jobs)

export const jobNotices = async (): Promise<ServerNotice[]> =>
  (await read()).jobs.filter(needsYou).map((job) => ({
    id: `job:${job.id}`,
    level: job.state === 'failed' || (job.kind === 'verify' && job.result?.fixed !== true) ? ('warning' as const) : ('info' as const),
    title: `${JOB_TITLE[job.kind]}${job.subject === job.ticket ? '' : `: ${job.subject}`} (${job.ticket})`,
    text: jobSummary(job),
    link: `?project=${encodeURIComponent(job.ticket)}`,
  }))

export const jobSession = async (id: string): Promise<{ sessionId: string; cwd: string; host: string } | null> => {
  const job = await findJob(id)
  if (!job.sessionId || !job.cwd) return null
  return { sessionId: job.sessionId, cwd: job.cwd, host: (await machineOfJob(job)).host }
}

export const jobLaneSession = async (ticket: string, bug: string): Promise<string | null> => (await read()).sessions[`${ticket}:${bug}`]?.sessionId ?? null
