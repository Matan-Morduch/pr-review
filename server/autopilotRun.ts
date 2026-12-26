import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { actingAs } from './actor.ts'
import { automationState, onBugsPolled, pollProject, projectSwitch, setSwitch } from './automation.ts'
import { startSlices } from './nextSlices.ts'
import { prepareNow, preparesOf } from './prepareNext.ts'
import { restackBusy, startStackUpdate } from './restack.ts'
import { restackCandidates } from '../src/factory/restackWork.ts'
import { slicesAsk, buildProjectOf } from '../src/factory/nextSlicesAsk.ts'
import { askAgain, type AutopilotStore, trackedTickets, changeAutopilot, changedPolicy, cleanHours, cleanLimits, dropToAsk, isPaused, limitNews, missedNow, noteRun, policyOfProject, readAutopilot, saveSetup, setAlways, todaysCount } from './autopilot.ts'
import { unanswered } from '../src/factory/autopilotSetup.ts'
import { events } from './events.ts'
import { loadHub, postTicketComment, readProjects, setTicketState } from './hub.ts'
import { addJob, allJobs, changeResult, onAutopilot, pump } from './jobs.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { registerTimer } from './timers.ts'
import { investigateAlert, listWork, loadAlerts, runKey } from './work.ts'
import { type BugTicket, WITH_QA_STATE } from '../src/hub/automation.ts'
import { TICKET_ID } from '../src/hub/hub.ts'
import type { Job } from '../src/hub/jobs.ts'
import { alertToReuse } from '../src/work/work.ts'
import { type ActionId, ACTIONS, cleanLevels, headerText, isAction, type Levels, type Policy, rowOf } from '../src/factory/autopilot.ts'
import { AUTOPILOT_BAD, AUTOPILOT_RUN, type BadNews, PROPOSAL_ACCEPTED, PROPOSAL_DISMISSED, recordOf } from '../src/factory/autopilotRecord.ts'
import { type Candidate, candidatesOf, checkComment, featureCheckBusy, planOf, previewText, STANDALONE } from '../src/factory/autopilotWork.ts'
import { featureLeftAlone, wholeFeatureDone } from '../src/factory/itemFeature.ts'
import { featureDoneUnlessSkipped } from '../src/factory/featureCheck.ts'
import { readMarks } from './items.ts'
import { activeWaits } from './waits.ts'
import { budgetFact, proposalFacts } from '../src/factory/inboxAutopilot.ts'
import type { InboxFacts } from '../src/factory/inboxTypes.ts'
import { type ActsDone, isWaiting, type Proposal, proposalCards, reconcileProposals, withAct } from '../src/factory/proposals.ts'
import { askAgainRequest, canAlways } from '../src/factory/alwaysDo.ts'
import { isDue, keptItems, sendAtOf, type SendItem, sendItemOf, waitsToSend } from '../src/factory/sendQueue.ts'

const PROPOSALS_FILE = path.join(DATA_DIR, 'proposals.json')
const QUEUE_FILE = path.join(DATA_DIR, 'send-queue.json')
const NEW_ALERT_MS = 24 * 60 * 60 * 1000
const LATER_MS = 24 * 60 * 60 * 1000

interface StoredProposals {
  proposals: Proposal[]
  acts: ActsDone
}

const readProposals = async (): Promise<StoredProposals> => {
  const stored = (await readJson(PROPOSALS_FILE)) as Partial<StoredProposals> | null
  return { proposals: stored?.proposals ?? [], acts: stored?.acts ?? {} }
}
const readQueue = async (): Promise<SendItem[]> => ((await readJson(QUEUE_FILE)) as { items?: SendItem[] } | null)?.items ?? []
const saveQueue = (items: SendItem[]) => writeJson(QUEUE_FILE, { items: keptItems(items) })

// One at a time: a pass, a click and the send queue read the same state and must not start the same thing twice.
let turn: Promise<unknown> = Promise.resolve()
const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
  const next = turn.then(work)
  turn = next.catch(() => undefined)
  return next
}

const now = () => new Date().toISOString()
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 240)

const alertCandidates = async (): Promise<Candidate[]> => {
  const [{ alerts }, { items }] = await Promise.all([loadAlerts(), listWork(true)])
  return alerts
    .filter((alert) => !alert.handled && Date.now() - Date.parse(alert.at) < NEW_ALERT_MS && alertToReuse(items, alert.link) === null)
    .map((alert) => ({ key: `alert:${alert.link}`, action: 'investigate', project: STANDALONE, subject: alert.title, title: `Investigate the alert: ${alert.title}`, why: `new in ${alert.channel}`, doing: { type: 'alert', link: alert.link, title: alert.title }, causeAt: alert.at }))
}

const policyFor = async (project: string, store: AutopilotStore): Promise<{ policy: Policy; since: string | null }> => {
  if (project === STANDALONE) return { policy: { on: store.standalone.on, levels: store.standalone.levels }, since: store.standalone.since }
  const { levels, since } = policyOfProject(store, project)
  return { policy: { on: await projectSwitch(project), levels }, since }
}

// Unread pull requests or plan mean "not done": the check of the whole feature waits for the next pass.
const featureDoneOf = async (project: string) => {
  const [hub, { items }, marks, waits] = await Promise.all([loadHub(false), listWork(true), readMarks(), activeWaits()])
  const found = hub.projects.find((candidate) => candidate.ticket === project)
  // A check you skipped, or turned Off for this feature, is not started.
  return found && !featureLeftAlone(project, marks, waits) ? featureDoneUnlessSkipped(wholeFeatureDone(found, items), marks, project) : null
}

// Only asked here: By itself is the next-slices timer, with its check for a machine with room.
const slicesAsks = async (project: string, policy: Policy): Promise<Candidate[]> => {
  if (policy.levels['next-slices'] !== 'ask') return []
  const [{ items }, tracked] = await Promise.all([listWork(), trackedTickets()])
  return items.flatMap((item) => (buildProjectOf(item.ticket, tracked) === project ? [slicesAsk(item, project)] : [])).filter((candidate): candidate is Candidate => candidate !== null)
}

const restacks = async (project: string, policy: Policy): Promise<Candidate[]> => {
  if (project === STANDALONE || policy.levels.restack !== 'self') return []
  const found = (await loadHub(false)).projects.find((candidate) => candidate.ticket === project)
  if (!found) return []
  const tried = new Set((await events.all()).flatMap((event) => (event.type === AUTOPILOT_RUN && typeof event.data?.key === 'string' && event.data.key.startsWith('restack:') ? [event.data.key] : [])))
  return restackCandidates(found, policy, { busy: restackBusy(found), tried })
}

const candidatesFor = async (project: string, policy: Policy): Promise<Candidate[]> => [...(await workCandidatesFor(project, policy)), ...(await slicesAsks(project, policy)), ...(await restacks(project, policy)), ...(project === STANDALONE ? [] : await preparesOf(project, policy))]

const workCandidatesFor = async (project: string, policy: Policy): Promise<Candidate[]> => {
  if (project === STANDALONE) return policy.on ? alertCandidates() : []
  const [{ settings, bugs, rollouts, holds, holdsEnded }, jobs, featureDone] = await Promise.all([automationState(project), allJobs(), featureDoneOf(project).catch(() => null)])
  return candidatesOf({ project, bugs, rollouts, holds, holdsEnded, fullstack: settings.fullstack, jobs: jobs.filter((job) => job.ticket === project), watching: policy.on && policy.levels['check-demo'] === 'self', now: Date.now(), featureDone, featureCheckElsewhere: featureCheckBusy(jobs, project) })
}

const contextOf = async (store: AutopilotStore, policy: Policy, since: string | null) => ({ policy, since, paused: store.paused !== null, today: await todaysCount(), limits: store.limits })

const answered = (project: string, proposals: Proposal[], queue: SendItem[]) =>
  new Set([...proposals.filter((entry) => entry.project === project && (entry.state === 'accepted' || entry.state === 'dismissed')), ...queue.filter((entry) => entry.project === project && entry.state !== 'gone')].map((entry) => entry.key))

const moveTicket = async (candidate: Candidate): Promise<void> => {
  if (candidate.doing.type !== 'move') return
  const { ticket, to, job } = candidate.doing
  await setTicketState(ticket, to, { project: candidate.project, action: 'move', job, why: candidate.why.length > 120 ? `${candidate.why.slice(0, 119)}…` : candidate.why })
  await changeResult(job, (result) => ({ ...result, moved: [...(Array.isArray(result.moved) ? result.moved : []), `${ticket} -> ${to}`] }))
  await Promise.all([pollProject(candidate.project), loadHub(true).catch(() => undefined)])
}

const comment = async (ticket: string, body: string, job: string): Promise<void> => {
  await postTicketComment(ticket, body)
  await changeResult(job, (result) => ({ ...result, commentedOn: [...(Array.isArray(result.commentedOn) ? result.commentedOn : []), ticket] }))
}

// Does the exact thing a candidate names, once. What you confirmed is yours; the rest is counted as Autopilot's.
const doIt = async (candidate: Pick<Candidate, 'doing' | 'project' | 'action' | 'key' | 'title' | 'subject' | 'countsAsRun'>, by: 'you' | 'app'): Promise<void> => {
  const { doing, project, action, key, title, subject } = candidate
  const ran = (run: string) => (by === 'app' ? noteRun({ project, action, key, run, text: `Autopilot started: ${title}`, subject, counts: candidate.countsAsRun }) : undefined)
  if (doing.type === 'job') {
    const job = await addJob(project, doing.request, by, by === 'app' ? action : undefined)
    if (job) await ran(`job:${job.id}`)
    return
  }
  if (doing.type === 'move') {
    await actingAs(by, () => moveTicket(candidate as Candidate))
    if (by === 'app') await ran(`move:${key}`)
    else {
      const job = (await allJobs()).find((found) => found.id === doing.job)
      if (job) await actingAs(by, () => comment(doing.ticket, checkComment(job), doing.job))
    }
    return
  }
  if (doing.type === 'comment') return actingAs(by, () => comment(doing.ticket, doing.body, doing.job))
  if (doing.type === 'restack') {
    const started = await startStackUpdate(doing.ticket)
    await ran(`restack:${started.ref}`)
    return
  }
  if (doing.type === 'prepare') {
    const run = await prepareNow(doing)
    if (run) await ran(run)
    return
  }
  if (doing.type === 'slices') {
    await startSlices(doing.work, doing.slices, by)
    await ran(runKey(doing.work, false))
    return
  }
  const view = await investigateAlert({ link: doing.link, title: doing.title })
  await ran(runKey(view.id, false))
}

const enqueue = async (candidate: Candidate): Promise<void> => {
  const item = sendItemOf(candidate, randomUUID(), now())
  await saveQueue([...(await readQueue()), item])
  events.note({ type: 'send.queued', by: 'app', ticket: candidate.project, text: `Waiting to send: ${candidate.title}`, data: { project: candidate.project, action: candidate.action, key: candidate.key } })
}

const stoppedByLimit = new Map<string, number>()

// The next pass tries again, so the same failure is told once a day and not every minute.
const noteFailure = async ({ title, project, action, key }: Candidate, error: unknown): Promise<void> => {
  console.error(`[pr-review] Autopilot could not do "${title}"`, error)
  const told = (await events.all()).some((event) => event.type === 'autopilot.failed' && event.data?.key === key && Date.now() - Date.parse(event.at) < LATER_MS)
  if (!told) events.note({ type: 'autopilot.failed', by: 'app', ticket: project, text: `Autopilot could not do it: ${title}. ${reasonOf(error)}`, data: { project, action, key } })
}

const pass = async (project: string): Promise<void> => {
  const store = await readAutopilot()
  const { policy, since } = await policyFor(project, store)
  const all = await candidatesFor(project, policy)
  const wanted = new Set(all.map((candidate) => candidate.key))
  const queue = await readQueue()
  if (queue.some((item) => item.project === project && item.state === 'waiting' && !wanted.has(item.key)))
    await saveQueue(queue.map((item) => (item.project === project && item.state === 'waiting' && !wanted.has(item.key) ? { ...item, state: 'gone', settledAt: now() } : item)))
  const before = await readProposals()
  const done = answered(project, before.proposals, await readQueue())
  const plan = planOf(all.filter((candidate) => !done.has(candidate.key)), await contextOf(store, policy, since))
  const after = reconcileProposals(before.proposals, project, plan.propose, now(), randomUUID)
  if (after.opened.length + after.gone.length > 0 || JSON.stringify(after.proposals) !== JSON.stringify(before.proposals)) await writeJson(PROPOSALS_FILE, { ...before, proposals: after.proposals })
  for (const proposal of after.opened) events.note({ type: 'proposal.opened', by: 'app', ticket: project, text: `Autopilot asks: ${proposal.title}`, data: { project, action: proposal.action, key: proposal.key } })
  for (const candidate of plan.run) {
    const waits = !candidate.clicked && candidate.action !== 'ticket-fix' && waitsToSend(candidate) !== null
    await (waits ? enqueue(candidate) : doIt(candidate, 'app')).catch((error: unknown) => noteFailure(candidate, error))
  }
  stoppedByLimit.set(project, plan.skip.filter(({ why }) => why === 'cap' || why === 'budget').length)
  await limitNews()
}

export const passNow = (project: string): Promise<void> => inTurn(() => actingAs('app', () => pass(project)))

const bad = (project: string, action: ActionId, why: BadNews, text: string, ticket = project) => events.note({ type: AUTOPILOT_BAD, by: 'app', ticket, text, data: { project, action, why } })

const afterFinished = async (id: string): Promise<void> => {
  const job = (await allJobs()).find((candidate) => candidate.id === id)
  if (!job) return
  await noteOutcome(job)
  await passNow(job.ticket)
}

const noteOutcome = async (job: Job): Promise<void> => {
  if (job.kind === 'verify' && job.result?.fixed === false) {
    const why = `The check of #${job.input.pr} on demo failed`
    bad(job.ticket, 'fix', 'failed-check', why)
    if (await dropToAsk(job.ticket, 'fix', why)) events.note({ type: 'autopilot.dropped', by: 'app', ticket: job.ticket, text: `"${rowOf('fix').name}" is back to Ask me: ${why}`, data: { project: job.ticket, action: 'fix' } })
  }
  if (job.kind === 'revert' && /\/pull\/\d+/.test(String(job.result?.prUrl ?? ''))) bad(job.ticket, 'fix', 'reverted', `#${job.input.pr} is being reverted`)
}

const wasFixed = (bug: BugTicket) => bug.stateType === 'completed' || WITH_QA_STATE(bug.state)

onBugsPolled((project, before, after) => {
  void (async () => {
    const reopened = after.filter((bug) => !wasFixed(bug) && bug.stateType !== 'canceled' && before.some((old) => old.id === bug.id && wasFixed(old)))
    if (reopened.length === 0) return
    const [all, jobs] = await Promise.all([events.all(), allJobs()])
    for (const bug of reopened) {
      // Undo from the log puts a ticket back too; that is counted there.
      if (all.some((event) => event.type === 'undone' && event.ticket === bug.id && Date.now() - Date.parse(event.at) < 60 * 60 * 1000)) continue
      if (jobs.some((job) => job.kind === 'fix' && job.subject === bug.id && job.state === 'done')) bad(project, 'fix', 'reopened', `${bug.id} was reopened after its fix`, bug.id)
      if (all.some((event) => event.type === 'ticket.moved' && event.ticket === bug.id && event.data?.project === project)) bad(project, 'move', 'reopened', `${bug.id} was reopened after Autopilot moved it`, bug.id)
    }
  })().catch((error: unknown) => console.error('[pr-review] reopened bugs could not be noted', error))
})

onAutopilot({ finished: afterFinished, tick: passNow })
registerTimer({ name: 'standalone', label: 'Bugs without a feature', everyMs: 5 * 60_000, safety: 'outward', run: () => passNow(STANDALONE) })

const drain = async (): Promise<void> => {
  const store = await readAutopilot()
  for (const item of await readQueue()) {
    if (!isDue(item, store.workHours, Date.now())) continue
    const { policy } = await policyFor(item.project, store)
    const candidate = (await candidatesFor(item.project, policy)).find((found) => found.key === item.key)
    const plan = candidate ? planOf([candidate], await contextOf(store, policy, null)) : null
    const settle = async (state: SendItem['state']) => saveQueue((await readQueue()).map((entry) => (entry.id === item.id ? { ...entry, state, settledAt: now() } : entry)))
    if (plan?.skip.some(({ why }) => why === 'paused' || why === 'cap' || why === 'budget')) continue
    if (!candidate || plan?.run.length !== 1) {
      await settle('gone')
      continue
    }
    // Marked first: a message that could not be sent must not be sent again and again.
    await settle('sent')
    try {
      await doIt(candidate, 'app')
      events.note({ type: 'send.sent', by: 'app', ticket: item.project, text: item.title, where: item.message && item.doing.type === 'job' ? 'slack' : 'linear', data: { project: item.project, action: item.action, key: item.key } })
      if (item.project !== STANDALONE) await pump(item.project)
    } catch (error) {
      events.note({ type: 'send.failed', by: 'app', ticket: item.project, text: `Could not send: ${item.title}. ${reasonOf(error)}`, data: { project: item.project, action: item.action } })
    }
  }
}
registerTimer({ name: 'send-queue', label: 'Waiting to send', everyMs: 30_000, safety: 'outward', run: () => inTurn(drain) })

/* ---------- what the pages ask ---------- */

const requireProject = async (value: unknown): Promise<string> => {
  const ticket = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (!TICKET_ID.test(ticket) || !(await readProjects()).projects.some((project) => project.ticket === ticket)) throw new HttpError(404, 'No such project')
  return ticket
}

const recordsOf = async (project: string, levels: Levels) => {
  const all = await events.all()
  return Object.fromEntries(ACTIONS.map((row) => [row.id, recordOf(all, project, row.id, levels[row.id])]))
}

const previewFor = async (project: string, policy: Policy): Promise<string> => {
  const store = await readAutopilot()
  const { proposals } = await readProposals()
  const done = answered(project, proposals, await readQueue())
  const candidates = (await candidatesFor(project, policy)).filter((candidate) => !done.has(candidate.key))
  const plan = planOf(candidates, await contextOf(store, policy, null))
  // What you are asked already is not news.
  const asked = new Set(proposals.filter((proposal) => proposal.state === 'open').map((proposal) => proposal.key))
  return previewText({ ...plan, propose: plan.propose.filter((candidate) => !asked.has(candidate.key)) })
}

export const autopilotStatus = async (project: string | null) => {
  const store = await readAutopilot()
  const [today, limit, { proposals }, queue] = await Promise.all([todaysCount(), limitNews(), readProposals(), readQueue()])
  const { policy } = project ? await policyFor(project, store) : { policy: null }
  return {
    paused: store.paused,
    limit,
    today,
    limits: store.limits,
    workHours: store.workHours,
    onForNew: store.onForNew,
    standalone: { on: store.standalone.on, levels: store.standalone.levels, header: headerText(store.standalone) },
    usual: store.usual ?? {},
    missed: missedNow(),
    waiting: { proposals: proposals.filter((proposal) => isWaiting(proposal, now())).length, toSend: queue.filter((item) => item.state === 'waiting').length },
    project: project && policy ? { ticket: project, ...policy, header: headerText(policy), dropped: policyOfProject(store, project).dropped ?? {}, unanswered: unanswered(policyOfProject(store, project)), records: await recordsOf(project, policy.levels) } : null,
  }
}

const saveAutopilot = async (body: Record<string, unknown>) => {
  const project = body.project === undefined ? null : await requireProject(body.project)
  const flag = (value: unknown, before: boolean): boolean => {
    if (value === undefined) return before
    if (typeof value !== 'boolean') throw new HttpError(400, 'Use true or false')
    return value
  }
  const standalone = (typeof body.standalone === 'object' && body.standalone !== null ? body.standalone : null) as { on?: unknown; levels?: unknown } | null
  const on = project && body.on !== undefined ? flag(body.on, true) : null
  await changeAutopilot((store) => ({
    ...store,
    limits: cleanLimits(body.limits, store.limits),
    workHours: cleanHours(body.workHours, store.workHours),
    onForNew: flag(body.onForNew, store.onForNew),
    standalone: standalone ? { ...changedPolicy(store.standalone, standalone.levels ?? store.standalone.levels), on: flag(standalone.on, store.standalone.on) } : store.standalone,
    projects: project ? { ...store.projects, [project]: changedPolicy(policyOfProject(store, project), body.levels ?? {}) } : store.projects,
  }))
  if (project && on !== null) await setSwitch(project, on)
  if (project) events.note({ type: 'autopilot.saved', by: 'you', ticket: project, text: `Autopilot of ${project}: ${(await autopilotStatus(project)).project?.header}`, data: { project } })
  // The answer must not wait for the runs it starts.
  const changed = project ?? (standalone ? STANDALONE : null)
  if (changed) void passNow(changed).then(() => (changed === STANDALONE ? undefined : pump(changed))).catch((error: unknown) => console.error('[pr-review] Autopilot pass failed', error))
  return autopilotStatus(project)
}

const pauseAll = async (body: Record<string, unknown>) => {
  if (typeof body.paused !== 'boolean') throw new HttpError(400, 'paused must be true or false')
  const { paused } = body
  const before = await isPaused()
  await changeAutopilot((store) => ({ ...store, paused: paused ? (store.paused ?? now()) : null }))
  if (before !== paused) events.note({ type: 'autopilot.paused', by: 'you', text: paused ? 'Autopilot paused: what runs finishes, nothing new starts' : 'Autopilot resumed', data: { paused } })
  return autopilotStatus(null)
}

export const listProposals = async (project: string | null) => {
  const { proposals } = await readProposals()
  return { cards: proposalCards(proposals.filter((proposal) => !project || proposal.project === project), now()) }
}

const ACTS = new Set(['accept', 'always', 'later', 'dismiss'])

const actOnProposals = async (body: Record<string, unknown>) => {
  const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === 'string') : []
  const act = typeof body.act === 'string' && ACTS.has(body.act) ? (body.act as 'accept' | 'always' | 'later' | 'dismiss') : null
  const key = typeof body.key === 'string' && /^[\w:-]{8,200}$/.test(body.key) ? body.key : null
  if (ids.length === 0 || !act || !key) throw new HttpError(400, 'Which proposal, and what to do with it?')
  return inTurn(async () => {
    const stored = await readProposals()
    const done = stored.acts[key]
    const asked = act === 'always' ? stored.proposals.find((proposal) => ids.includes(proposal.id)) : undefined
    if (asked && !canAlways(asked)) throw new HttpError(400, 'The app cannot do this by itself')
    const undo = asked ? { undo: askAgainRequest(asked.project, asked.action) } : {}
    if (done) return { text: done.text, ...undo, ...(await listProposals(null)) }
    const chosen = stored.proposals.filter((proposal) => ids.includes(proposal.id) && (proposal.state === 'open' || proposal.state === 'later'))
    const set = async (proposals: Proposal[], state: Proposal['state'], over: Partial<Proposal> = {}) => {
      const changed = new Set(proposals.map((proposal) => proposal.id))
      const current = await readProposals()
      await writeJson(PROPOSALS_FILE, { ...current, proposals: current.proposals.map((proposal) => (changed.has(proposal.id) ? { ...proposal, state, settledAt: now(), ...over } : proposal)) })
    }
    const finish = async (text: string) => {
      const current = await readProposals()
      await writeJson(PROPOSALS_FILE, { ...current, acts: withAct(current.acts, key, text, now()) })
      return { text, ...(await listProposals(null)) }
    }
    const finishYes = async (text: string) => {
      if (!asked) return finish(text)
      const { project, action } = asked
      if (!(await setAlways(project, action))) return finish(`${text}. It stays as it is, because this action is set to Never`)
      events.note({ type: 'autopilot.saved', by: 'you', ticket: project, text: `Always for this project: "${rowOf(action).name}" now runs by itself`, data: { project, action } })
      // The answer must not wait for what else this starts.
      void Promise.resolve().then(() => passNow(project)).then(() => pump(project)).catch((error: unknown) => console.error('[pr-review] Autopilot pass failed', error))
      return { ...(await finish(`${text}. From now on "${rowOf(action).name}" runs by itself in this project`)), ...undo }
    }
    if (chosen.length === 0) return finishYes('It was answered already')
    const { project, action } = chosen[0]
    const about = (count: number) => ({ project, action, count })
    if (act === 'later') {
      await set(chosen, 'later', { until: new Date(Date.now() + LATER_MS).toISOString(), settledAt: undefined })
      return finish('Comes back tomorrow')
    }
    if (act === 'dismiss') {
      await set(chosen, 'dismissed')
      events.note({ type: PROPOSAL_DISMISSED, by: 'you', ticket: project, text: `You said no: ${chosen.map((proposal) => proposal.title).join(', ')}`.slice(0, 400), data: about(chosen.length) })
      return finish('Dismissed')
    }
    const failed: string[] = []
    let started = 0
    const store = await readAutopilot()
    for (const proposal of chosen) {
      const { policy } = await policyFor(proposal.project, store)
      const still = (await candidatesFor(proposal.project, policy)).some((candidate) => candidate.key === proposal.key)
      if (!still) {
        await set([proposal], 'gone')
        continue
      }
      // Marked first, so a click that arrives twice or a crash in between never runs it twice.
      await set([proposal], 'accepted')
      try {
        await doIt(proposal, 'you')
        started += 1
      } catch (error) {
        await set([proposal], 'open', { settledAt: undefined })
        failed.push(`${proposal.title}: ${reasonOf(error)}`)
      }
    }
    if (started > 0) events.note({ type: PROPOSAL_ACCEPTED, by: 'you', ticket: project, text: `You said yes: ${chosen.map((proposal) => proposal.title).join(', ')}`.slice(0, 400), data: about(started) })
    for (const changed of new Set(chosen.map((proposal) => proposal.project))) if (changed !== STANDALONE) await pump(changed)
    if (failed.length > 0) throw new HttpError(502, failed.join(' · '))
    return finishYes(started > 0 ? `Started ${started === 1 ? chosen[0].title : `${started} of ${chosen.length}`}` : 'Not needed any more')
  })
}

// Undo of "Always do this": it asks again, and a message that still waits to be sent becomes a question again. What already runs goes on.
const askAgainFor = async (body: Record<string, unknown>) => {
  const project = await requireProject(body.project)
  const { action } = body
  if (!isAction(action)) throw new HttpError(400, 'Which action?')
  await inTurn(async () => {
    await askAgain(project, action)
    const items = await readQueue()
    const back = (item: SendItem) => item.project === project && item.action === action && item.state === 'waiting'
    if (items.some(back)) await saveQueue(items.map((item) => (back(item) ? { ...item, state: 'gone', settledAt: now() } : item)))
  })
  events.note({ type: 'autopilot.saved', by: 'you', ticket: project, text: `"${rowOf(action).name}" asks you first again`, data: { project, action } })
  void passNow(project).catch((error: unknown) => console.error('[pr-review] Autopilot pass failed', error))
  return { text: `"${rowOf(action).name}" asks you first again. What already started goes on` }
}

export const autopilotFacts = async (): Promise<Pick<InboxFacts, 'proposals' | 'budget'>> => ({
  proposals: proposalFacts((await listProposals(null)).cards),
  budget: budgetFact(await limitNews(), [...stoppedByLimit.values()].reduce((sum, count) => sum + count, 0)),
})

export const listSendQueue = async () => {
  const [items, { workHours }] = await Promise.all([readQueue(), readAutopilot()])
  return { items: items.filter((item) => item.state === 'waiting').map((item) => ({ ...item, sendAt: new Date(sendAtOf(item, workHours)).toISOString() })) }
}

const cancelSend = async (body: Record<string, unknown>) =>
  inTurn(async () => {
    const items = await readQueue()
    const item = items.find((candidate) => candidate.id === body.id)
    if (!item) throw new HttpError(404, 'No such message')
    if (item.state === 'sent') throw new HttpError(409, 'It was sent already')
    if (item.state === 'waiting') {
      await saveQueue(items.map((entry) => (entry === item ? { ...entry, state: 'cancelled', settledAt: now() } : entry)))
      events.note({ type: 'send.cancelled', by: 'you', ticket: item.project, text: `You stopped: ${item.title}`, data: { project: item.project, action: item.action } })
    }
    return listSendQueue()
  })

export const autopilotRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  const route = `${method} ${url.pathname}`
  const asked = url.searchParams.get('project')
  if (route === 'GET /autopilot') return autopilotStatus(asked ? await requireProject(asked) : null)
  if (route === 'PUT /autopilot') return saveAutopilot(await body())
  if (route === 'POST /autopilot/pause') return pauseAll(await body())
  if (route === 'POST /autopilot/setup') return saveSetup(await body()).then(() => ({ ok: true }))
  if (route === 'POST /autopilot/ask-again') return askAgainFor(await body())
  if (route === 'POST /autopilot/preview') {
    const draft = await body()
    const project = draft.project === undefined ? STANDALONE : await requireProject(draft.project)
    const { policy } = await policyFor(project, await readAutopilot())
    return { text: await previewFor(project, { on: typeof draft.on === 'boolean' ? draft.on : policy.on, levels: cleanLevels(draft.levels, policy.levels) }) }
  }
  if (route === 'GET /proposals') return listProposals(asked)
  if (route === 'POST /proposals/act') return actOnProposals(await body())
  if (route === 'GET /send-queue') return listSendQueue()
  if (route === 'POST /send-queue/cancel') return cancelSend(await body())
  throw new HttpError(404, 'Unknown Autopilot route')
}
