import { isTestRepo, parseDevtest, scoreLine } from '../hub/devtest'
import { questionCardsOf } from '../hub/devtestQuestions'
import { type HubPr, type HubProject, restackPlan } from '../hub/hub'
import { isFinished, projectWait } from '../hub/hubFold'
import { type Wait, waitNote } from '../hub/waits'
import { type BuildRow, buildRows, mergeMarks, startedMarks } from '../work/buildProgress'
import { addedParts } from '../work/addedParts'
import { canHostSessions, sessionPrefix, sliceSessionStates } from '../work/sessions'
import { isOpening, type WaitingSession, waitsUnder, waitText } from '../work/waiting'
import { fits, recommendMachine } from '../hub/machinePick'
import { terminalNow } from '../hub/terminals'
import { planBlock } from '../work/planReview'
import { fixTicketOf } from '../work/work'
import type { Job } from '../hub/jobs'
import type { BarSegment, Candidate, ChildStage, ItemTone, StackRow } from './itemTypes'
import { findingsOf, isFeatureDevtest, type ItemMarks, lastDevtest, prFactsOf, type WorkFacts, type World } from './itemWorld'
import { buildingSlices, reopens, waitsForRoom, workCandidate } from './itemWork'
import { prTitleParts, shortPrTitle, sliceWord } from '../lib/prTitle'
import { stackGraph } from './stackGraph'
import { featureId, workOfTicket } from './ids'
import { CHECK_WITHIN_MS, isChecked, prHref, pullId, stageOfPr, viewOfPr } from './stage'
import { type DemoCheck, demoCheckOf, type VerifySkip, verifySkipOf } from './featureCheck'


// A bug's fix belongs to the bug, not to the stack of its feature, and so does its E2E suite in playwright-e2e.
export const stackPrs = (project: HubProject | null): HubPr[] => {
  if (!project) return []
  const root = project.tickets.find((ticket) => ticket.id === project.ticket)
  return project.prs.filter((pr) => pr.state !== 'closed' && !isTestRepo(pr.repo) && (pr.bug !== true || root?.bug === true))
}

const slicesOf = (item: WorkFacts | null, project: HubProject | null): BuildRow[] => {
  if (!item || item.slices.length === 0) return []
  const prs = (project?.prs ?? []).map((pr) => ({ number: pr.number, title: pr.title, url: pr.url, headRef: pr.headRef, draft: pr.draft, state: pr.state, status: pr.status }))
  const added = item.launch ? addedParts(item.slices, [...(item.sessions ?? []), ...(item.waiting ?? []).map((session) => session.request)], item.ticket, item.droppedParts) : []
  const slices = [...item.slices, ...added]
  const marks = mergeMarks(startedMarks([...(item.launch?.started ?? []), ...added.map((slice) => slice.id)]), item.buildMarks ?? {})
  const order = slices.map((slice) => slice.id)
  const rows = buildRows(slices, marks, prs, item.running && item.step?.name === 'launch', sliceSessionStates(order, item.sessions ?? [], item.sessionsOpening, item.ticket, [], item.waiting))
  // The pull request of an added part may belong to a bug, which has its own place.
  const inStack = new Set(stackPrs(project).map((pr) => pr.number))
  return rows.filter((row) => row.pr === null || inStack.has(row.pr.number) || !added.includes(row.slice))
}

const looseWaiting = (item: WorkFacts | null, slices: readonly BuildRow[]): WaitingSession[] => (item?.waiting ?? []).filter((session) => !slices.some((row) => session === waitsUnder(item?.waiting, row.slice.id)))

const unbuilt = (slices: readonly BuildRow[], prs: readonly HubPr[]): BuildRow[] => slices.filter((row) => row.pr === null || !prs.some((pr) => pr.number === row.pr?.number))

export interface FeatureDone {
  at: string
  prs: number
}

// Every row merged: an open PR, or a planned slice that has no PR yet, is a row that is not.
const doneOf = (statuses: readonly string[], project: HubProject): FeatureDone | null => {
  const at = project.prs.filter((pr) => pr.state === 'merged' && !isTestRepo(pr.repo)).map((pr) => pr.mergedAt ?? '').sort().at(-1) ?? ''
  if (statuses.length === 0 || statuses.some((status) => status !== 'merged')) return null
  return { at, prs: statuses.length }
}

// What still changes the feature after its last PR merged. The test on demo waits for it, so one test covers a whole round of fixes.
// An open pull request whose bug is closed already belongs to no list: it is merged or closed by you.
const leftOver = (project: HubProject): Candidate[] => {
  const inStack = new Set(stackPrs(project).map((pr) => pr.number))
  return project.prs.flatMap((pr): Candidate[] => {
    const bugs = project.tickets.filter((ticket) => ticket.bug === true && pr.tickets.includes(ticket.id))
    const isOver = bugs.length > 0 && bugs.every((bug) => bug.stateType === 'completed' || bug.stateType === 'canceled')
    if (pr.state !== 'open' || pr.status === 'queued' || isTestRepo(pr.repo) || inStack.has(pr.number) || !isOver) return []
    return [{ who: 'you', stage: 'close', urgency: 2, what: `merge or close #${pr.number}`, sub: `${bugs.map((bug) => bug.id).join(', ')} is closed already, and this pull request is still open`, action: { label: 'Open the PR', do: 'open', href: prHref(pr) } }]
  })
}

export const openFixes = (project: HubProject, jobs: readonly Pick<Job, 'ticket' | 'kind' | 'state' | 'subject'>[]): string[] => {
  const inStack = new Set(stackPrs(project).map((pr) => pr.number))
  const prs = project.prs.filter((pr) => pr.state === 'open' && !isTestRepo(pr.repo) && !inStack.has(pr.number))
  const fixing = jobs.filter((job) => job.ticket === project.ticket && FIXING.has(job.kind) && (job.state === 'queued' || job.state === 'running'))
  return [...prs.map((pr) => `#${pr.number}`), ...new Set(fixing.map((job) => `the fix of ${job.subject}`))]
}

const FIXING = new Set<Job['kind']>(['fix', 'revert', 'implement', 'build'])

// The page asks you only for a fresh feature; Autopilot checks a done feature however long it waited in line.
const ASK_WITHIN_MS = 7 * CHECK_WITHIN_MS
const freshDone = (done: FeatureDone | null, now: number): FeatureDone | null => (done && now - Date.parse(done.at) <= ASK_WITHIN_MS ? done : null)

export const wholeFeatureDone = (project: HubProject, work: readonly WorkFacts[]): FeatureDone | null => {
  if (isFinished(project)) return null
  const chosen = workOfTicket(work.map((entry) => ({ id: entry.id, ticket: entry.ticket, fixTicket: entry.kind === 'alert' ? fixTicketOf(entry) : null, archived: entry.archived, createdAt: entry.createdAt })), project.ticket)
  const item = work.find((entry) => entry.id === chosen?.id) ?? null
  const prs = stackPrs(project)
  return doneOf([...prs.map((pr) => pr.status), ...unbuilt(slicesOf(item, project), prs).map(() => 'slice'), ...looseWaiting(item, slicesOf(item, project)).map(() => 'slice')], project)
}

// The page shows such a feature as Closed, On hold or Waiting, not as a check to run.
export const featureLeftAlone = (ticket: string, marks: Pick<ItemMarks, 'archived' | 'holds'>, waits: readonly Pick<Wait, 'ticket' | 'state'>[]): boolean =>
  marks.archived[featureId(ticket)] !== undefined || marks.holds[featureId(ticket)] !== undefined || waits.some((wait) => wait.ticket === ticket && wait.state === 'waiting')

const prRow = (world: World, project: HubProject, pr: HubPr, slice: string | null, place: { depth: number; blocks: number }): FullRow => {
  const facts = { ...prFactsOf(world, project.ticket, pr), skipped: verifySkipOf(world.marks, project.ticket, pr.mergedAt) !== null }
  const stage = stageOfPr(pr, facts, world.now)
  const reason = pr.state === 'open' ? world.updatesStopped?.[pullId(pr)] : undefined
  const seen = viewOfPr(pr, facts, stage)
  const view = reason !== undefined && seen.who !== 'app' ? { ...seen, who: 'you' as const, urgency: 0 as const, tone: 'stopped' as const, statusText: 'Update stopped', detail: reason, filter: 'you' as const, verb: 'resolve the stopped update of', action: { label: 'Resolve', do: 'open' as const, href: prHref(pr) } } : seen
  const named = prTitleParts(pr.title)
  const part = slice ?? named.slice
  return {
    id: pullId(pr),
    kind: 'pr',
    label: sliceWord(part),
    title: named.slice === part ? named.text : shortPrTitle(pr.title),
    fullTitle: pr.title,
    mergedAt: pr.mergedAt,
    checked: pr.state === 'merged' && isChecked(facts, pr.mergedAt),
    repo: pr.repo,
    number: pr.number,
    parent: pr.parent,
    depth: place.depth,
    stage,
    status: pr.status,
    statusText: view.statusText,
    tone: view.tone,
    filter: view.filter,
    detail: view.detail,
    behind: view.filter !== 'merging' && pr.state === 'open' && (pr.behindParent || pr.onMergedParent === true),
    draft: pr.draft && pr.state === 'open',
    additions: pr.additions,
    deletions: pr.deletions,
    blocks: place.blocks,
    tickets: pr.tickets,
    action: view.action,
    href: prHref(pr),
    who: view.who,
    urgency: view.urgency,
    verb: view.verb,
  }
}

type FullRow = StackRow & { who: Candidate['who']; urgency: Candidate['urgency']; verb: string }

export const WAITS = 'Waits for room'

const SLICE_VIEW: Record<BuildRow['state'], { tone: ItemTone; text: string; who: Candidate['who'] }> = {
  waiting: { tone: 'waiting', text: 'Waiting', who: 'app' },
  building: { tone: 'moving', text: 'Building', who: 'app' },
  opening: { tone: 'moving', text: 'Starting', who: 'app' },
  session: { tone: 'moving', text: 'Building', who: 'app' },
  pr: { tone: 'moving', text: 'Building', who: 'app' },
  review: { tone: 'moving', text: 'Built', who: 'app' },
  done: { tone: 'moving', text: 'Built', who: 'app' },
  merged: { tone: 'done', text: 'Merged', who: 'nobody' },
  stopped: { tone: 'stopped', text: 'Stopped', who: 'you' },
  failed: { tone: 'stopped', text: 'Did not start', who: 'you' },
  room: { tone: 'waiting', text: WAITS, who: 'app' },
  blocked: { tone: 'stopped', text: 'Blocked', who: 'you' },
}

const HOUR_MS = 60 * 60_000
const lasting = (ms: number) => (ms < HOUR_MS ? `${Math.max(1, Math.round(ms / 60_000))} min` : ms < 48 * HOUR_MS ? `${Math.round(ms / HOUR_MS)} h` : `${Math.round(ms / (24 * HOUR_MS))} days`)

const needsText = (needs: readonly string[]) => `waits for ${needs.map(sliceWord).join(' and ')} to open ${needs.length === 1 ? 'its PR' : 'their PRs'}`

const NO_MACHINE = 'waiting for room on a machine'

// Why a slice that could start has not: the first reason that holds.
export const readyWait = (item: WorkFacts, halted: World['halted']): string => {
  const atOnce = item.launch?.parallel ?? 'fit'
  const building = buildingSlices(item)
  if (halted) return 'ready · waits because Autopilot is paused'
  if (planBlock(item) !== null) return 'ready · waits until you approve the plan'
  if (atOnce !== 'fit' && building.length >= atOnce) return `ready · waits: ${building.length} of ${atOnce} at once are building (${building.map(sliceWord).join(', ')})`
  if (item.launch?.noRoom) return `ready · ${NO_MACHINE}`
  return 'ready · starts within 2 min'
}

// The whole question is on its sheet.
const MAX_QUESTION = 180
const short = (text: string) => (text.length > MAX_QUESTION ? `${text.slice(0, MAX_QUESTION).replace(/\s+\S*$/, '')}…` : text)

interface Stopped {
  text: string
  detail: string
  tone: 'you' | 'stopped'
  verb: string
  label: string
  terminal: NonNullable<StackRow['terminal']>
}

export const sessionOfPart = (item: Pick<WorkFacts, 'sessions' | 'ticket'>, id: string) => item.sessions?.findLast((session) => !session.error && session.name === `${sessionPrefix(item.ticket)}${id.toLowerCase()}`)

// A part counts as building until its session says otherwise: it asks you, or Claude stopped there without a pull request.
const stoppedIn = (world: World, item: WorkFacts, row: BuildRow, machineOf: (id: string) => string): Stopped | null => {
  const session = row.state === 'session' ? sessionOfPart(item, row.slice.id) : undefined
  if (!session) return null
  const seen = terminalNow(world.terminals, session, world.now)
  const ago = (at: string) => lasting(world.now - Date.parse(at))
  const on = machineOf(session.machine)
  const terminal = { name: session.name, machine: on, questions: seen.state === 'asks' ? seen.questions : [], askId: seen.state === 'asks' ? seen.askId : null, at: session.machine }
  if (seen.state === 'asks') return { terminal, text: 'Waits for you', tone: 'you', verb: 'answer Claude on', label: 'Answer…', detail: `${short(seen.questions.map((entry) => entry.question).join(' · ')) || short(seen.about ?? '') || 'Claude asks you something'} · ${seen.since ? `asked ${ago(seen.since)} ago ` : ''}on ${on}` }
  const stuck = { terminal, text: 'Stuck', tone: 'stopped' as const, verb: 'look at the stuck', label: 'Look…' }
  if (seen.state === 'stopped') return { ...stuck, detail: `Claude stopped without a PR · quiet for ${ago(seen.since)} on ${on}` }
  if (seen.state === 'closed') return { ...stuck, detail: `its conversation on ${on} is closed and there is no PR · started ${ago(session.at)} ago` }
  return null
}

type RoomRow = Pick<StackRow, 'detail' | 'action' | 'more'>

// What a waiting session says, and the ways to start it now: on the freest other machine that has room, or where it waits.
const roomRow = (world: World, item: WorkFacts, { request, why }: WaitingSession, machineOf: (id: string) => string): RoomRow => {
  if (!why) return { detail: 'Claude is starting', action: null }
  const loads = world.loads ?? []
  const start = (label: string, machine: string) => ({ label, do: 'start-session' as const, data: { work: item.id, name: request.name, machine } })
  const other = recommendMachine(loads.filter((load) => load.id !== why.machine && canHostSessions(load) && fits(load)))
  // Memory, disk and a machine that does not answer hold a click too, so no button promises it.
  const here = ['memory', 'disk', 'down', 'cannot'].includes(why.kind) ? [] : [start('Start here now', why.machine)]
  const [action = null, ...more] = [...(other ? [start(`Start on ${machineOf(other)}`, other)] : []), ...here]
  return { detail: waitText(world.halted ? { ...why, kind: 'paused' } : why, machineOf, world.now), action, ...(more.length > 0 ? { more } : {}) }
}

const sliceRow = (row: BuildRow, all: readonly BuildRow[], item: WorkFacts, machineOf: (id: string) => string, now: number, halted: World['halted'], stopped: Stopped | null, room: RoomRow | null): FullRow => {
  const launched = item.launch !== null
  const noRoom = row.state === 'failed' && waitsForRoom(item, row.slice.id)
  const again = row.state === 'stopped' && reopens(item, row.slice.id, now)
  const needs = row.slice.dependsOn.filter((id) => !all.some((other) => other.slice.id === id && other.pr !== null))
  // A build started before the app went on by itself waits for your click; one click and the rest follows.
  const isYours = item.launch?.mode === 'herdr' && !item.guided && row.state === 'waiting' && needs.length === 0
  const view = isYours ? { tone: 'you' as const, text: 'Ready', who: 'you' as const } : launched ? SLICE_VIEW[noRoom || again ? 'waiting' : row.state] : { tone: 'waiting' as const, text: 'Planned', who: 'nobody' as const }
  const session = item.sessions?.findLast((candidate) => !candidate.error && candidate.name.endsWith(`-${row.slice.id.toLowerCase()}`))
  const machine = session ? machineOf(session.machine) : null
  const waits = launched ? (needs.length > 0 ? needsText(needs) : isYours ? 'ready · the next ones start by themselves after it' : readyWait(item, halted)) : row.slice.dependsOn.length > 0 ? `after ${row.slice.dependsOn.map(sliceWord).join(', ')}` : 'waits for no other part'
  const saysRoom = noRoom || (row.state === 'waiting' && waits.endsWith(NO_MACHINE))
  const isAdded = !item.slices.some((slice) => slice.id === row.slice.id)
  const shown: FullRow = {
    ...(isAdded ? { added: true } : {}),
    id: `slice:${item.id}:${row.slice.id}`,
    kind: 'slice',
    label: sliceWord(row.slice.id),
    title: row.slice.title,
    repo: null,
    number: null,
    parent: null,
    depth: 0,
    stage: launched ? 'build' : 'plan',
    status: 'slice',
    statusText: saysRoom ? WAITS : view.text,
    tone: view.tone,
    filter: view.who === 'you' ? 'you' : view.tone === 'moving' ? 'claude' : 'waiting',
    detail: noRoom ? `ready · ${NO_MACHINE}` : again ? 'Claude did not start on it · the app tries again when there is room' : row.state === 'waiting' ? waits : (session && machine && row.state === 'session' ? `${machine} · building ${lasting(now - Date.parse(session.at))}` : [machine, row.note].filter(Boolean).join(' · ')) || (row.state === 'stopped' ? 'Claude did not start on it' : 'building'),
    behind: false,
    draft: false,
    additions: 0,
    deletions: 0,
    blocks: all.filter((other) => other.slice.dependsOn.includes(row.slice.id)).length,
    tickets: [],
    action: view.who === 'you' ? { label: row.state === 'blocked' ? 'Answer' : isYours ? 'Build' : 'Start again', do: row.state === 'blocked' ? 'reply' : 'build', data: { slice: row.slice.id } } : null,
    href: null,
    ...(machine ? { machine } : {}),
    who: view.who,
    urgency: isYours ? 1 : 0,
    verb: row.state === 'blocked' ? 'answer Claude on' : isYours ? 'build' : 'restart',
  }
  if (row.state === 'room' && room) return { ...shown, ...room }
  // A part of the plan is started again by the app; one from the chat only the project's own Claude knows.
  const look = { label: 'Look…', do: 'terminal' as const, data: { part: row.slice.id } }
  if (stopped) return { ...shown, statusText: stopped.text, tone: stopped.tone, filter: 'you', detail: stopped.detail, action: { ...look, label: stopped.label }, who: 'you', urgency: 0, verb: stopped.verb, terminal: stopped.terminal }
  return isAdded && shown.who === 'you' && row.state !== 'blocked' ? { ...shown, action: look } : shown
}

// A session that is no part of the plan has a line only while it waits.
const waitingRow = (world: World, item: WorkFacts, session: WaitingSession, machineOf: (id: string) => string): FullRow => ({
  id: `waiting:${item.id}:${session.request.name}`,
  kind: 'slice',
  label: '',
  title: session.request.name,
  repo: null,
  number: null,
  parent: null,
  depth: 0,
  stage: 'build',
  status: 'slice',
  statusText: isOpening(session) ? 'Starting' : WAITS,
  tone: isOpening(session) ? 'moving' : 'waiting',
  filter: isOpening(session) ? 'claude' : 'waiting',
  behind: false,
  draft: false,
  additions: 0,
  deletions: 0,
  blocks: 0,
  tickets: [],
  href: null,
  who: 'app',
  urgency: 0,
  verb: 'build',
  ...(isOpening(session) ? { detail: 'Claude is starting', action: null } : roomRow(world, item, session, machineOf)),
})

const nameOf = (row: Pick<StackRow, 'label' | 'number' | 'title'>) => [row.label, row.number === null ? '' : `#${row.number}`].filter(Boolean).join(' ') || row.title

const TONES: ItemTone[] = ['done', 'moving', 'you', 'stopped', 'waiting']
export const barOf = (rows: readonly Pick<StackRow, 'tone'>[]): BarSegment[] => TONES.map((tone) => ({ tone, count: rows.filter((row) => row.tone === tone).length })).filter((segment) => segment.count > 0)

export const waitingReviewsOf = (world: World): number => new Set(world.projects.flatMap((project) => project.prs.filter((pr) => pr.state === 'open' && (pr.status === 'ready' || pr.status === 'review')).map(pullId))).size

export interface FeatureParts {
  rows: StackRow[]
  stages: ChildStage[]
  candidates: Candidate[]
  extra: string[]
  independent: string[][]
  plan: { label: string; number: number; onto: string; merged: boolean; parent: string; parentNumber: number }[]
  waitingOn: string[]
  finished: boolean
  hasStack: boolean
  demoCheck: DemoCheck | null
  // Verify of the whole feature, skipped once all its PRs merged.
  verifySkipped: VerifySkip | null
}

// The merge queue brings its own PRs up to date, so a hand-made update starts above them.
export const updatePlan = (prs: HubPr[]) => restackPlan(prs.map((pr) => (pr.status === 'queued' ? { ...pr, behindParent: false, onMergedParent: false } : pr)))

const devtestCandidate = (world: World, project: HubProject, rows: readonly StackRow[], skipped: boolean): Candidate | null => {
  const job = lastDevtest(world, project.ticket)
  const newest = world.jobs.findLast((candidate) => candidate.ticket === project.ticket && isFeatureDevtest(candidate))
  const done = skipped ? null : freshDone(doneOf(rows.map((row) => row.status), project), world.now)
  if (done && newest?.stopped && newest.state === 'failed') return { who: 'you', stage: 'verify', urgency: 1, tone: 'stopped', what: 'start the test on demo again: you stopped it', sub: 'What Claude did is kept', at: newest.finishedAt, action: { label: 'Run…', do: 'run-menu' }, more: [{ label: 'Try again', do: 'retry', data: { job: newest.id } }] }
  if (job && (job.state === 'queued' || job.state === 'running')) {
    const byAutopilot = job.action === 'feature-check'
    const sub = [byAutopilot ? 'Autopilot started it' : '', job.state === 'queued' ? 'waiting for its turn' : 'Claude plans it, clicks through demo and writes a report'].filter(Boolean).join(' · ')
    return { who: 'app', stage: 'verify', urgency: 1, what: 'test the whole feature on demo', sub, at: job.startedAt ?? job.createdAt, action: { label: 'Watch', do: 'watch', data: { job: job.id } } }
  }
  if (job && !job.seen && job.state === 'failed') return { who: 'you', stage: 'verify', urgency: 1, tone: 'stopped', what: 'look at the test on demo that stopped', at: job.finishedAt, action: { label: 'Run…', do: 'run-menu' } }
  if (job?.state === 'done') {
    const report = parseDevtest(job.result)
    const open = findingsOf(world, job).filter((finding) => finding.ticket === null && !finding.dismissed && !finding.settled).length
    const asked = world.jobs.some((candidate) => candidate.ticket === project.ticket && candidate.kind === 'ask' && candidate.createdAt > job.createdAt)
    const marks = (world.devtestQuestions ?? []).filter((mark) => mark.project === project.ticket)
    const questions = asked || !report ? 0 : questionCardsOf(job, report.questions, marks, world.jobs, []).filter((card) => card.state === 'open').length
    if (report && (open > 0 || (questions > 0 && !job.seen))) {
      const what = open > 0 ? `go through ${open} bug${open === 1 ? '' : 's'} the test on demo found` : `answer ${questions} question${questions === 1 ? '' : 's'} from the test on demo`
      return { who: 'you', stage: 'verify', urgency: 2, what, sub: scoreLine(report), row: { report: true }, at: job.finishedAt, action: { label: 'Open the report', do: 'report', data: { job: job.id } } }
    }
  }
  const tested = done !== null && job !== null && job.state === 'done' && (job.startedAt ?? job.createdAt) > done.at
  if (!done || tested) return null
  const fixes = openFixes(project, world.jobs)
  return { who: 'you', stage: 'verify', urgency: 2, what: 'test the whole feature on demo', sub: [`All ${done.prs} PRs merged`, fixes.length > 0 ? `better after ${fixes.slice(0, 3).join(', ')}${fixes.length > 3 ? ` and ${fixes.length - 3} more` : ''}, so one test covers every fix` : ''].filter(Boolean).join(' · '), at: done.at, action: { label: 'Run…', do: 'run-menu' }, more: [{ label: 'Skip the test on demo', do: 'skip-check' }] }
}

export const restackWords = (pr: string, parent: string) => `${pr} still shows the changes of ${parent}. Update it to see only its own`

const behindCandidate = (world: World, project: HubProject, plan: FeatureParts['plan'], rows: readonly StackRow[]): Candidate | null => {
  const first = plan[0]
  if (!first) return null
  const position = rows.findIndex((row) => row.number === first.number)
  const more = plan.length > 1 ? `${plan.length} PRs are updated` : ''
  if (first.merged) {
    const short = (number: number, label: string) => rows.find((row) => row.number === number)?.label || label
    const what = `update ${first.label} to ${first.onto} (${first.parent} is merged)`
    const sub = [restackWords(short(first.number, first.label), short(first.parentNumber, first.parent)), more].filter(Boolean).join(' · ')
    const byItself = world.automation[project.ticket]?.settings.auto === true && world.restack?.[project.ticket] === 'self' && world.halted === null
    return byItself ? { who: 'app', stage: 'review', urgency: 1, what, sub: `${sub} · Autopilot does it`, position, action: { label: 'Watch…', do: 'update-stack' } } : { who: 'you', stage: 'review', urgency: 1, what, sub, position, action: { label: 'Update…', do: 'update-stack' } }
  }
  return { who: 'you', stage: 'review', urgency: 1, what: `update the stack · ${first.label} needs the newest ${first.onto}`, sub: more, position, action: { label: 'Update the stack…', do: 'update-stack' } }
}

export const featureParts = (world: World, project: HubProject | null, item: WorkFacts | null): FeatureParts => {
  const prs = stackPrs(project)
  const slices = slicesOf(item, project)
  const sliceOf = new Map(slices.flatMap((row) => (row.pr ? [[row.pr.number, row.slice.id] as const] : [])))
  const graph = stackGraph(prs)
  const byId = new Map(prs.map((pr) => [pullId(pr), pr]))
  const prRows = project ? graph.order.flatMap((id) => {
    const pr = byId.get(id)
    return pr ? [prRow(world, project, pr, sliceOf.get(pr.number) ?? null, { depth: graph.nodes.get(id)?.depth ?? 0, blocks: graph.blocks(id) })] : []
  }) : []
  const machineOf = (id: string) => world.machines[id] ?? id
  const roomOf = (item: WorkFacts, id: string) => {
    const session = waitsUnder(item.waiting, id)
    return session ? roomRow(world, item, session, machineOf) : null
  }
  const pending = item ? [...unbuilt(slices, prs).map((row) => sliceRow(row, slices, item, machineOf, world.now, world.halted, stoppedIn(world, item, row, machineOf), roomOf(item, row.slice.id))), ...looseWaiting(item, slices).map((session) => waitingRow(world, item, session, machineOf))] : []
  const labelOf = (pr: { number: number }) => nameOf([...prRows, ...pending].find((row) => row.number === pr.number) ?? { label: '', number: pr.number, title: '' })
  // A draft on an open parent is built; what it waits for is the parent's review.
  const full = [...prRows.map((row) => (row.statusText === 'Waiting' && row.parent !== null && row.tone === 'waiting' ? { ...row, detail: `its review waits for ${labelOf({ number: row.parent })}` } : row)), ...pending]
  const byRepo = [...new Set(prs.map((pr) => pr.repo))].map((repo) => prs.filter((pr) => pr.repo === repo))
  const plan = byRepo.flatMap(updatePlan).map((step) => ({ label: labelOf(step.pr), number: step.pr.number, onto: step.ontoMerged ? step.onto.baseRef : labelOf(step.onto), merged: step.ontoMerged === true, parent: labelOf(step.onto), parentNumber: step.onto.number }))

  // Its diff still repeats the merged parent: reviewing it waits for the restack.
  const repeatsParent = new Set(plan.filter((step) => step.merged).map((step) => step.number))
  const candidates = full.flatMap((row, position): Candidate[] =>
    row.who === 'nobody' || row.verb === '' || (row.number !== null && repeatsParent.has(row.number) && (row.status === 'review' || row.status === 'ready')) ? [] : [{ who: row.who, stage: row.stage, urgency: row.urgency, what: `${row.verb} ${nameOf(row)}`, blocks: row.who === 'you' ? row.blocks : 0, position, action: row.action, tone: row.who === 'you' && row.tone === 'stopped' && !row.behind ? 'stopped' : undefined, sub: row.status === 'asks' ? '' : row.status === 'slice' ? row.detail : '' }],
  )
  const launched = item?.launch !== null && item?.launch !== undefined
  // Slices that only wait are one line for the build, not one each.
  const build = candidates.filter((candidate) => candidate.who === 'app' && candidate.stage === 'build')
  const halted = world.halted !== null && !item?.running && pending.some((row) => row.detail.startsWith('ready'))
  const buildLine: Candidate[] = (launched || (item?.waiting ?? []).length > 0) && build.length > 0 && pending.length > 0 ? halted ? [{ who: 'you', stage: 'build', urgency: 1, what: 'let the build go on', sub: `Autopilot is paused, so no new part starts`, action: { label: 'Open Activity', do: 'open', href: '?at=activity' } }] : [{ who: 'app', stage: 'build', urgency: 0, what: `build ${pending.length === 1 ? pending[0].label : `${pending.length} parts`}`, sub: buildNote(pending), action: { label: 'Watch', do: 'watch' } }] : []
  const own = item ? workCandidate(item, waitingReviewsOf(world), prs.length > 0, world.machines, world.now) : null
  const move = project ? behindCandidate(world, project, plan, full) : null
  const allMerged = project ? doneOf(full.map((row) => row.status), project) : null
  const verifySkipped = project && allMerged ? verifySkipOf(world.marks, project.ticket, allMerged.at) : null
  const devtest = project ? devtestCandidate(world, project, full, verifySkipped !== null) : null
  const finished = project !== null && isFinished(project)
  const waitingOn = project && !finished ? (projectWait(project, world.viewer) ?? []) : []
  const rows = full.map(({ who: _who, urgency: _urgency, verb: _verb, ...row }) => row)
  const merged = rows.filter((row) => row.status === 'merged').length
  const merging = rows.filter((row) => row.filter === 'merging').length
  return {
    rows,
    stages: rows.map((row) => row.stage),
    candidates: [...candidates.filter((candidate) => !build.includes(candidate)), ...buildLine, ...(own ? [own] : []), ...(move ? [move] : []), ...(devtest ? [devtest] : []), ...(project && !finished ? leftOver(project) : [])],
    extra: [merged > 0 ? `${merged} merged` : '', merging > 0 ? `${merging} merging` : '', candidates.some((candidate) => candidate.who === 'you') && pending.length > 0 && launched ? buildNote(pending) : ''].filter(Boolean),
    independent: sideBySide(rows),
    plan,
    waitingOn,
    finished,
    hasStack: rows.length > 0,
    demoCheck: project ? demoCheckOf(world.marks, project.ticket, item?.demoCheckAdvice ?? null) : null,
    verifySkipped,
  }
}

// PRs on the same parent do not need each other, so they can be reviewed side by side.
const sideBySide = (rows: readonly StackRow[]): string[][] => {
  const groups = new Map<string, string[]>()
  for (const row of rows) {
    if (row.kind !== 'pr' || row.stage !== 'review' || row.parent === null) continue
    const parent = `${row.repo}#${row.parent}`
    groups.set(parent, [...(groups.get(parent) ?? []), row.id])
  }
  return [...groups.values()].filter((group) => group.length > 1)
}

const buildNote = (all: readonly StackRow[]) => {
  // What asks you or is stuck is said by its own next step.
  const rows = all.filter((row) => row.terminal === undefined)
  const building = rows.filter((row) => row.tone === 'moving').length
  const room = rows.filter((row) => row.statusText === WAITS).length
  const again = rows.filter((row) => row.detail.startsWith('Claude did not start') && row.tone === 'waiting').length
  const ready = rows.filter((row) => row.detail.startsWith('ready') && row.statusText !== WAITS).length
  const waiting = rows.length - building - room - ready - again
  const slots = rows.find((row) => row.detail.startsWith('ready · waits: ') && row.detail.includes('at once are building'))?.detail.replace('ready · waits: ', '')
  return [building > 0 ? `${building} building` : '', ready > 0 ? `${ready} ready to start${slots ? `, ${slots}` : ''}` : '', again > 0 ? `${again} to start again` : '', room > 0 ? `${room} waiting for room on a machine` : '', waiting > 0 ? `${waiting} waiting for the part before them` : ''].filter(Boolean).join(' · ')
}

export const waitCandidate = (world: World, ticket: string | null): Candidate | null => {
  const wait = ticket === null ? undefined : world.waits.find((candidate) => candidate.ticket === ticket)
  if (!wait) return null
  const note = waitNote(wait, new Date(world.now)).replace(`${wait.reason} · `, '')
  if (wait.state === 'waiting') return { who: 'others', stage: 'verify', urgency: 0, what: wait.reason, sub: note, at: wait.since, ...(wait.thread ? { action: { label: 'Open the thread', do: 'open', href: wait.thread } } : {}) }
  return { who: 'you', stage: 'verify', urgency: 0, what: wait.state === 'answered' ? `read the answer from ${wait.reply?.who ?? 'them'}` : 'no answer yet, send a reminder', sub: note, at: wait.reply?.at ?? wait.until, action: { label: wait.state === 'answered' ? 'Read the answer' : 'Write the reminder', do: 'reply', data: { wait: wait.ticket } } }
}
