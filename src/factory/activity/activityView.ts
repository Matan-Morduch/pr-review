import type { Tone } from '../ui/kit'
import type { EventRow } from '../events'
import type { Measures } from '../measures'
import { missedText, missedTimers } from '../watchdog'
import { vpnHint } from '../../hub/vpn'
import type { MachineCpu } from '../../hub/cpuShare'
import type { SignInKind } from '../../lib/signIn'
import type { SessionRow } from './machineSessions'

export type RunState = 'running' | 'queued' | 'done' | 'failed' | 'stopped'

export interface RunRow {
  id: string
  kind: string
  what: string
  on: string
  ticket: string
  about: string | null
  pr: string | null
  by: 'you' | 'app' | null
  tier: string
  state: RunState
  machine: string | null
  startedAt: string | null
  finishedAt: string | null
  tools: number | null
  cost: number | null
  activity: string
  said: string
  waitsFor: string
  needsYou: boolean
  seen: boolean
  href: string
  can: { open: boolean; message: boolean; stop: boolean; retry: boolean }
}

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const s = (count: number) => (count === 1 ? '' : 's')
const joined = (parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ')

const RUN_WHAT: Record<string, string> = {
  review: 'Your review',
  order: 'Prepare the review',
  'pre-review': 'Claude’s first check',
  'pre-review-fix': 'Fix what Claude’s first check found',
  'rule-pr': 'Write a review rule',
  chat: 'Your message',
  restack: 'Update the stack',
  'merge-fix': 'Bring in the newest master',
  'merge-checks': 'Fix the checks',
  'merge-judge': 'Compare with your approval',
  rollout: 'Look if it is on demo',
  'waits-check': 'Read the answers you wait for',
  'waits-ping': 'Send a reminder',
  'work-alerts': 'Read the alert channels',
  'slack-channels': 'List the Slack channels',
  'release-post': 'Send the release message',
  btw: 'Answer a question',
  evidence: 'Walkthrough from the tests',
  improve: 'Read your notes about this app',
  herdr: 'Claude at work',
  'job:devtest': 'Test on demo',
  'job:investigate': 'Look into a bug',
  'job:handover': 'Hand over',
  'job:fix': 'Fix in a draft pull request',
  'job:verify': 'Check on demo',
  'job:ticket': 'Create a ticket',
  'job:ask': 'Post questions to Slack',
  'job:replies': 'Read the replies',
  'job:spec-sync': 'Compare the spec with Slack',
  'job:improvements': 'Look for requests in Slack',
  'job:done-report': 'What is still open',
  'job:monitor': 'Check production',
  'job:chat': 'Your question',
  'job:research': 'Research',
  'job:build': 'Build',
  'job:implement': 'Build',
  'job:revert': 'Revert',
  'job:release-draft': 'Prepare the release message',
}

export const runWhat = (kind: string, fallback = 'Claude'): string => RUN_WHAT[kind] ?? (/^(ask|reply|explain|fields):/.test(kind) ? 'Answer a question' : fallback)

export type RunPlace = { type: 'job'; id: string } | { type: 'pr'; ref: string } | { type: 'work'; id: string; team: boolean } | { type: 'feature'; ticket: string } | { type: 'herdr'; machine: string; name: string } | { type: 'other' }

// The key of a run says what it works on, and so which server function stops it or hands it a message.
export const placeOfRun = (key: string): RunPlace => {
  const job = /^job:(.+)$/.exec(key)
  if (job) return { type: 'job', id: job[1] }
  const work = /^work(-team)?:(w-[a-z0-9]+)$/.exec(key)
  if (work) return { type: 'work', id: work[2], team: work[1] !== undefined }
  const feature = /^orchestrator:([a-z][a-z0-9]*-\d+)$/i.exec(key)
  if (feature) return { type: 'feature', ticket: feature[1].toUpperCase() }
  const session = /^herdr:([^:]+):(.+)$/.exec(key)
  if (session) return { type: 'herdr', machine: session[1], name: session[2] }
  return /^[\w.-]+\/[\w.-]+#\d+$/.test(key) ? { type: 'pr', ref: key } : { type: 'other' }
}

// The answer of these reaches the review through the server, so a message may follow at once. A chat answer is taken over by the open PR page: the next run must not hide it.
const FOLLOWED_BY_SERVER = new Set(['review', 'order', 'restack'])

export const canOf = (run: { key: string; kind: string; state: RunState; hasSession: boolean; mayStartAgain: boolean }): RunRow['can'] => {
  const place = placeOfRun(run.key)
  const busy = run.state === 'running'
  const ended = run.state === 'failed' || run.state === 'stopped'
  if (place.type === 'herdr') return { open: true, message: false, stop: busy, retry: false }
  if (place.type === 'job') return { open: run.state !== 'queued', message: run.hasSession && run.state !== 'queued', stop: busy || run.state === 'queued', retry: ended }
  if (run.state === 'queued') return { open: false, message: false, stop: false, retry: false }
  const message = place.type === 'pr' ? run.hasSession && FOLLOWED_BY_SERVER.has(run.kind) : place.type === 'work' ? !place.team : place.type === 'feature' ? !busy : false
  return { open: true, message, stop: busy, retry: place.type === 'pr' && ended && run.mayStartAgain }
}

export const lastedFor = (ms: number): string => {
  if (ms < MINUTE) return `${Math.max(0, Math.floor(ms / SECOND))} s`
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min`
  const minutes = Math.floor((ms % HOUR) / MINUTE)
  return minutes === 0 ? `${Math.floor(ms / HOUR)} h` : `${Math.floor(ms / HOUR)} h ${minutes} min`
}

const two = (value: number) => String(value).padStart(2, '0')
export const clockText = (iso: string, now: number): string => {
  const date = new Date(iso)
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`
  if (date.toDateString() === new Date(now).toDateString()) return time
  const day = now - date.getTime() < 6 * DAY && date.getTime() <= now ? date.toLocaleDateString('en-US', { weekday: 'short' }) : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return `${day} ${time}`
}

export const agoText = (iso: string, now: number): string => {
  const passed = Math.max(0, now - Date.parse(iso))
  if (passed < DAY) return `${lastedFor(passed >= HOUR ? Math.floor(passed / HOUR) * HOUR : passed)} ago`
  const days = Math.floor(passed / DAY)
  return `${days} day${s(days)} ago`
}

export const moneyText = (value: number): string => (value === 0 ? '$0' : value < 0.01 ? 'under $0.01' : value < 100 ? `$${value.toFixed(2)}` : `$${Math.round(value)}`)

export const runTone = (run: Pick<RunRow, 'state' | 'needsYou'>): Tone => (run.state === 'running' ? (run.needsYou ? 'you' : 'moving') : run.state === 'queued' ? 'waiting' : run.state === 'done' ? 'done' : 'stopped')

export const runTitle = (run: Pick<RunRow, 'what' | 'on'>): string => joined([run.what, run.on])

const toolText = (tools: number | null) => tools !== null && tools > 0 && `${tools} action${s(tools)}`

export const runDetail = (run: RunRow, now: number): string => {
  const own = run.by === 'app' && run.kind.startsWith('job:') && 'Autopilot'
  if (run.state === 'queued') return joined([own, run.waitsFor])
  if (run.state === 'running') return joined([run.machine, run.startedAt && lastedFor(now - Date.parse(run.startedAt)), toolText(run.tools), own, run.needsYou && 'waits for your answer'])
  const end = run.state === 'done' ? 'finished' : run.state
  const took = run.startedAt && run.finishedAt ? `after ${lastedFor(Date.parse(run.finishedAt) - Date.parse(run.startedAt))}` : ''
  return joined([run.finishedAt ? `${end} ${clockText(run.finishedAt, now)}${took && ` ${took}`}` : end, run.machine, toolText(run.tools), run.cost !== null && run.cost > 0 && moneyText(run.cost), own])
}

export interface TierTag {
  text: string
  tone: Tone | undefined
}
const TIER_TAG: Record<string, TierTag> = {
  ask: { text: 'only reads', tone: 'done' },
  read: { text: 'only reads', tone: 'done' },
  'test-writes': { text: 'writes test data only', tone: 'moving' },
  'qa-e2e': { text: 'writes tests only', tone: 'moving' },
  'one-write': { text: 'one write outside the app', tone: 'you' },
  code: { text: 'writes code', tone: 'you' },
  'as-you': { text: 'runs as you', tone: 'you' },
}
export const tierTag = (tier: string): TierTag | null => TIER_TAG[tier] ?? null

const byStart = (left: RunRow, right: RunRow) => (left.startedAt ?? '').localeCompare(right.startedAt ?? '')

export const groupRuns = (runs: readonly RunRow[]) => ({
  now: runs.filter((run) => run.state === 'running' && !run.needsYou).sort(byStart),
  asks: runs.filter((run) => run.state === 'running' && run.needsYou).sort(byStart),
  queued: runs.filter((run) => run.state === 'queued'),
  finished: runs.filter((run) => run.state !== 'running' && run.state !== 'queued').sort((left, right) => (right.finishedAt ?? '').localeCompare(left.finishedAt ?? '')),
})

export interface QueuedWork {
  id: string
  lane: string
  what: string
  on: string
}

export const waitsForText = (job: QueuedWork, running: readonly QueuedWork[], atOnce: number, machine: { name: string; down: boolean } | null): string => {
  if (machine?.down) return `waits for ${machine.name}, which does not answer`
  const ahead = running.find((other) => other.lane === job.lane)
  if (ahead) return `starts when "${runTitle(ahead)}" ends`
  return running.length >= atOnce ? `waits for a free place${machine ? ` on ${machine.name}` : ''}, ${atOnce} at once` : 'starts within a minute'
}

export interface TimerRow {
  name: string
  label: string
  everyMs: number
  running: boolean
  startedAt: string | null
  lastAt: string | null
  nextAt: string | null
  error: string | null
  busySince?: string | null
}

export interface Line {
  tone: Tone
  title: string
  detail: string
}

export interface QueueRow {
  key: string
  owner: string
  repo: string
  number: number
  title: string
  queuedAt: string
  state: 'queued' | 'merged' | 'stopped'
  note: string
  needsYou: boolean
  mergedAt?: string | null
}

export interface MergeLine {
  entry: QueueRow
  tone: Tone
  pill: string
  detail: string
  steps: { name: 'Update' | 'Checks' | 'Merge'; state: 'done' | 'now' | 'next' }[]
}

// The words about the base branch and the checkout are what a queue saved before 26 Dec 2026 still holds.
const BEHIND = /needs an update from|behind its base|conflict|claude is merging|working out whether|works in the folder|the checkout is busy/i
const CHECKS = /check/i
const FIRST = /waits for #\d+|your approval|approved/i

// The queue keeps one sentence per PR; it says which of the three steps the PR is at.
const stepsOf = (entry: QueueRow): MergeLine['steps'] => {
  const at = BEHIND.test(entry.note) ? 0 : CHECKS.test(entry.note) ? 1 : /^(queued|trying)/.test(entry.note) ? 0 : 2
  return (['Update', 'Checks', 'Merge'] as const).map((name, index) => ({ name, state: index < at ? 'done' : index === at ? 'now' : 'next' }))
}

export const mergeLines = (entries: readonly QueueRow[], now: number): MergeLine[] => {
  const waiting = entries.filter((entry) => entry.state === 'queued').sort((left, right) => left.queuedAt.localeCompare(right.queuedAt))
  const ready = (entry: QueueRow) => !entry.needsYou && !FIRST.test(entry.note)
  const current = waiting.find(ready)
  const lines = waiting.map((entry): MergeLine => {
    if (entry === current) return { entry, tone: 'moving', pill: 'Merging', detail: entry.note, steps: stepsOf(entry) }
    if (entry.needsYou) return { entry, tone: 'you', pill: 'Needs you', detail: entry.note, steps: [] }
    return { entry, tone: 'waiting', pill: 'Queued', detail: joined([`Approved ${clockText(entry.queuedAt, now)}`, entry.note]), steps: [] }
  })
  const stopped = entries.filter((entry) => entry.state === 'stopped').map((entry): MergeLine => ({ entry, tone: 'stopped', pill: 'Stopped', detail: joined(['Merge stopped', entry.note]), steps: [] }))
  const order = (line: MergeLine) => (line.entry === current ? 0 : 1)
  return [...lines.sort((left, right) => order(left) - order(right)), ...stopped]
}

export interface MachineRow {
  id: string
  name: string
  // It was asked and did not answer yet.
  checking?: boolean
  reachable: boolean
  problem: string
  // What can be signed in there from the page.
  signIns?: SignInKind[]
  downSince: string | null
  cpu: number | null
  freeMemGb: number | null
  freeDiskGb: number | null
  sessions: number
  // Each Claude session there, matched to the app's records; missing while the machine was not asked yet.
  claude?: SessionRow[]
  // What each project uses of the CPU there; null while that is not known.
  cpuNow?: MachineCpu | null
  forInvestigations: boolean
  // Open features and items whose files are there.
  waits: string[]
  // New work goes here while another machine is down.
  takesNew: boolean
  // Only on a machine that checks its VPN, once it was checked.
  vpn?: { up: boolean; since: string }
}

const firstOf = (names: readonly string[], shown = 2) => (names.length <= shown ? names.join(' and ') : `${names.slice(0, shown).join(', ')} and ${names.length - shown} more`)

export const machineLine = (machine: MachineRow, runs: readonly RunRow[], now: number): Line & { pill: string } => {
  const here = (state: RunState) => runs.filter((run) => run.machine === machine.name && run.state === state).length
  const [running, queued] = [here('running'), here('queued')]
  const waiting = queued > 0 && `${queued} more wait${queued === 1 ? 's' : ''} for it`
  if (machine.checking) return { tone: 'waiting', title: machine.name, pill: 'Asking…', detail: 'Asking the machine how busy it is' }
  if (!machine.reachable) {
    const since = machine.downSince ? `Does not answer since ${clockText(machine.downSince, now)}` : 'Does not answer'
    const waits = machine.waits.length > 0 && `${firstOf(machine.waits)} wait${machine.waits.length === 1 ? 's' : ''} for it`
    return { tone: 'stopped', title: machine.name, pill: 'Does not answer', detail: joined([since, waits, running > 0 && `${running} piece${s(running)} of work there go${running === 1 ? 'es' : ''} on when it answers`, waiting]) }
  }
  const detail = joined([
    `${running} at work`,
    machine.cpu !== null && `CPU ${Math.round(machine.cpu * 100)}%`,
    machine.freeMemGb !== null && `${machine.freeMemGb} GB memory free`,
    machine.freeDiskGb !== null && `${machine.freeDiskGb} GB disk free`,
    machine.sessions > 0 && `${machine.sessions} Claude conversation${s(machine.sessions)} open`,
    waiting,
    machine.forInvestigations && 'Claude looks into bugs here',
    machine.takesNew && 'new work goes here for now',
    machine.problem,
  ])
  return { tone: machine.problem ? 'you' : 'done', title: machine.name, pill: machine.problem ? 'Needs a look' : 'Up', detail }
}

export interface BrokenLine {
  id: string
  tone: Tone
  title: string
  detail: string
  // A machine is mended on its own page; a timer only on the server.
  machine: boolean
}

// What stands on top of Now: each machine and each timer that does not work, and nothing when all of them do.
export const brokenLines = (machines: readonly MachineRow[], timers: readonly TimerRow[], now: number): BrokenLine[] => {
  const waitsFor = (machine: MachineRow) => machine.waits.length > 0 && `${firstOf(machine.waits)} wait${machine.waits.length === 1 ? 's' : ''} for it`
  const ofMachine = (machine: MachineRow): BrokenLine[] => {
    const line = (tone: Tone, title: string, detail: string): BrokenLine => ({ id: `machine:${machine.id}`, tone, title, detail, machine: true })
    if (machine.checking) return []
    if (!machine.reachable) return [line('stopped', `${machine.name} does not answer`, joined([machine.downSince && `since ${clockText(machine.downSince, now)}`, waitsFor(machine) || 'its work waits', 'the other machines carry on']))]
    if (machine.vpn && !machine.vpn.up) return [line('stopped', `${machine.name} cannot reach the database`, joined([`since ${clockText(machine.vpn.since, now)}`, vpnHint(machine.name)]))]
    return machine.problem ? [line('you', `${machine.name} needs a look`, machine.problem)] : []
  }
  const ofTimer = (timer: TimerRow): BrokenLine[] => {
    const line = (title: string, detail: string): BrokenLine => ({ id: `timer:${timer.name}`, tone: 'stopped', title, detail, machine: false })
    const last = timer.lastAt ? `it worked last ${agoText(timer.lastAt, now)}` : 'it did not work yet'
    const [missed] = missedTimers([timer], now)
    if (missed) return [line(missedText(missed), last)]
    return timer.error ? [line(`${timer.label}: the last time failed`, joined([timer.error, last]))] : []
  }
  return [...machines.flatMap(ofMachine), ...timers.flatMap(ofTimer)]
}

const WHERE: Record<NonNullable<EventRow['where']>, string> = { linear: 'Linear', github: 'GitHub', slack: 'Slack', app: 'this app' }

export const isWrite = (event: Pick<EventRow, 'where'>): boolean => event.where !== undefined && event.where !== 'app'

const whoDid = (event: EventRow) => (event.type.startsWith('merge.') ? 'Merge queue' : event.by === 'app' ? 'Autopilot' : 'You')

export interface LogLine extends Line {
  id: string
  url: string | null
  undo: boolean
}

export const logLine = (event: EventRow, now: number): LogLine => {
  const wrote = typeof event.data?.wrote === 'string' ? event.data.wrote : null
  const number = event.pr?.replace(/^.*#/, '#')
  const about = number && !(wrote ?? event.text).includes(number) && number
  return {
    id: event.id,
    tone: event.type === 'merge.stopped' || event.type === 'job.failed' ? 'stopped' : 'done',
    title: wrote ?? event.text,
    detail: joined([whoDid(event), event.where && WHERE[event.where], about, typeof event.data?.why === 'string' && event.data.why, clockText(event.at, now), event.undoneAt && `undone ${clockText(event.undoneAt, now)}`]),
    url: event.url ?? null,
    undo: event.undo !== undefined && event.undoneAt === null,
  }
}

export const filterLog = (events: readonly EventRow[], words: string, onlyWrites: boolean): EventRow[] => {
  const wanted = words.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return events
    .filter((event) => !onlyWrites || isWrite(event))
    .filter((event) => {
      const text = `${event.text} ${event.ticket ?? ''} ${event.item ?? ''} ${event.pr ?? ''}`.toLowerCase()
      return wanted.every((word) => text.includes(word))
    })
    .reverse()
}

// Filled by the step tags and the fold audit. Until they count, This week leaves the room out.
export interface ReadShare {
  percent: number
  before?: { percent: number; weeks: number } | null
  tags: { tag: string; lines: number; percent: number }[]
  laterBugs?: { ticket: string; tag: string }[]
}
export interface FoldAudit {
  checked: number
  hiddenLogic: number
}
export interface WeekAnswer {
  thisWeek: Measures & { read?: ReadShare; foldAudit?: FoldAudit }
  lastWeek: Measures & { read?: ReadShare; foldAudit?: FoldAudit }
}

export interface MeasureLine {
  tone: Tone
  name: string
  value: string
  detail: string
}

const NOTHING = 'nothing yet'
const orNone = <T>(value: T | null, say: (value: T) => string) => (value === null ? NOTHING : say(value))
const roundText = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1))
const percentOf = (part: number, all: number) => `${Math.round((part / all) * 100)}%`

const daysFor = (ms: number) => (ms < 48 * HOUR ? lastedFor(ms) : `${Math.round(ms / (24 * HOUR))} days`)

// The few numbers on top of History; the others are behind All numbers.
export const weekStats = ({ thisWeek, lastWeek }: WeekAnswer): { label: string; value: string }[] => [
  { label: `Merged · ${lastWeek.mergedPrs} last week`, value: String(thisWeek.mergedPrs) },
  { label: `Ticket to merged · ${orNone(lastWeek.leadMs, daysFor)} last week`, value: orNone(thisWeek.leadMs, daysFor) },
  { label: `Cost · ${moneyText(lastWeek.cost)} last week`, value: moneyText(thisWeek.cost) },
]

export const measureLines = ({ thisWeek, lastWeek }: WeekAnswer): MeasureLine[] => {
  const line = (name: string, say: (week: Measures) => string, more: string, bad = false): MeasureLine => ({ tone: bad ? 'you' : say(thisWeek) === NOTHING ? 'waiting' : 'done', name, value: say(thisWeek), detail: joined([more, `last week: ${say(lastWeek)}`]) })
  const demo = ({ demoChecks, demoFailed }: Measures) => (demoChecks > 0 ? percentOf(demoFailed, demoChecks) : NOTHING)
  const { accepted, offered, reopened, reverted } = thisWeek.proposals
  const wrong = [reopened > 0 && `${reopened} later reopened`, reverted > 0 && `${reverted} later reverted`].filter(Boolean).join(', ')
  return [
    line('Ticket to merged', (week) => orNone(week.leadMs, daysFor), 'from the new ticket to its merge, the middle PR'),
    line('Proposals accepted', (week) => (week.proposals.offered > 0 ? `${week.proposals.accepted} of ${week.proposals.offered}` : NOTHING), offered > 0 ? wrong || (accepted > 0 ? 'none later reopened or reverted' : 'you said no to all of them') : 'what Autopilot asked you', reopened + reverted > 0),
    line('Clicks per PR', (week) => orNone(week.clicksPerPr, roundText), 'from opening to merged, the middle PR'),
    line('Wait on Work', (week) => orNone(week.blockedWaitMs, lastedFor), 'how long something under Needs you waits, the middle one'),
    line('Fixes that failed on demo', demo, thisWeek.demoChecks > 0 ? `${thisWeek.demoFailed} of ${thisWeek.demoChecks} checks found the bug still there` : 'fixes that did not work on demo'),
    line('Cost per merged PR', (week) => orNone(week.costPerMergedPr, moneyText), `${moneyText(thisWeek.cost)} for ${thisWeek.runs} time${s(thisWeek.runs)} Claude worked and ${thisWeek.mergedPrs} merge${s(thisWeek.mergedPrs)} in the log of this app`),
    line('Work done twice', (week) => String(week.doubleRuns), 'the same work started twice', thisWeek.doubleRuns > 0),
  ]
}

export const pauseText = (autopilot: { paused: string | null } | null): string => (!autopilot ? '' : autopilot.paused !== null ? 'Autopilot paused' : 'Autopilot on')

export interface CiToday {
  waiting: number
  minutes: number
  more: boolean
}

export const ciToday = (runs: readonly { status: string | null; run_started_at?: string; updated_at: string }[], total: number, now: number): CiToday => {
  const waiting = runs.filter((run) => run.status !== 'completed' && run.status !== 'in_progress').length
  const ms = runs.filter((run) => run.run_started_at && (run.status === 'completed' || run.status === 'in_progress')).reduce((sum, run) => sum + Math.max(0, (run.status === 'completed' ? Date.parse(run.updated_at) : now) - Date.parse(run.run_started_at ?? '')), 0)
  return { waiting, minutes: Math.round(ms / MINUTE), more: total > runs.length }
}

// A stat card: the value is one short line, what waits is said beside the label.
export const ciStat = (ci: CiToday | null): { label: string; value: string } | null =>
  ci ? { label: joined(['CI today', ci.waiting > 0 && `${ci.waiting} wait${ci.waiting === 1 ? 's' : ''}`]), value: `${ci.more ? 'over ' : ''}${ci.minutes} min` } : null
