import type { Tone } from '../ui/kit'
import type { EventRow } from '../events'
import type { Measures } from '../measures'
import { shortPrTitle } from '../../lib/prTitle'
import { missedText, missedTimers } from '../watchdog'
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
  review: 'Review run',
  order: 'Order the review',
  'pre-review': 'Pre-review',
  'pre-review-fix': 'Fix what the pre-review found',
  'rule-pr': 'Write a review rule',
  chat: 'Your message',
  restack: 'Update the stack',
  'merge-fix': 'Bring master in',
  'merge-checks': 'Fix the checks',
  'merge-judge': 'Compare with your approval',
  rollout: 'Rollout check',
  'waits-check': 'Read the wait threads',
  'waits-ping': 'Send a ping',
  'work-alerts': 'Read the alert channels',
  'slack-channels': 'List the Slack channels',
  btw: 'Ask',
  evidence: 'Walkthrough from the tests',
  improve: 'Feedback review',
  herdr: 'Session',
  'job:devtest': 'Dev test',
  'job:investigate': 'Investigate',
  'job:handover': 'Hand over',
  'job:fix': 'Draft fix',
  'job:verify': 'Check on demo',
  'job:ticket': 'Create a ticket',
  'job:ask': 'Post questions to Slack',
  'job:replies': 'Read the replies',
  'job:spec-sync': 'Spec check',
  'job:improvements': 'Improvement scan',
  'job:done-report': 'What is still open',
  'job:monitor': 'Production check',
  'job:chat': 'Your question',
  'job:research': 'Research',
  'job:build': 'Build',
  'job:implement': 'Build',
  'job:revert': 'Revert',
}

export const runWhat = (kind: string, fallback = 'Claude run'): string => RUN_WHAT[kind] ?? (/^(ask|reply|explain|fields):/.test(kind) ? 'Ask' : fallback)

export type RunPlace = { type: 'job'; id: string } | { type: 'pr'; ref: string } | { type: 'work'; id: string; team: boolean } | { type: 'feature'; ticket: string } | { type: 'herdr' } | { type: 'other' }

// The key of a run says what it works on, and so which server function stops it or hands it a message.
export const placeOfRun = (key: string): RunPlace => {
  const job = /^job:(.+)$/.exec(key)
  if (job) return { type: 'job', id: job[1] }
  const work = /^work(-team)?:(w-[a-z0-9]+)$/.exec(key)
  if (work) return { type: 'work', id: work[2], team: work[1] !== undefined }
  const feature = /^orchestrator:([a-z][a-z0-9]*-\d+)$/i.exec(key)
  if (feature) return { type: 'feature', ticket: feature[1].toUpperCase() }
  if (key.startsWith('herdr:')) return { type: 'herdr' }
  return /^[\w.-]+\/[\w.-]+#\d+$/.test(key) ? { type: 'pr', ref: key } : { type: 'other' }
}

// The answer of these reaches the review through the server, so a message may follow at once. A chat answer is taken over by the open PR page: the next run must not hide it.
const FOLLOWED_BY_SERVER = new Set(['review', 'order', 'restack'])

export const canOf = (run: { key: string; kind: string; state: RunState; hasSession: boolean; mayStartAgain: boolean }): RunRow['can'] => {
  const place = placeOfRun(run.key)
  const busy = run.state === 'running'
  const ended = run.state === 'failed' || run.state === 'stopped'
  if (place.type === 'herdr') return { open: false, message: false, stop: false, retry: false }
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

const toolText = (tools: number | null) => tools !== null && tools > 0 && `${tools} tool call${s(tools)}`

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
  ask: { text: 'read-only', tone: 'done' },
  read: { text: 'read-only', tone: 'done' },
  'test-writes': { text: 'writes to test only', tone: 'moving' },
  'qa-e2e': { text: 'E2E suite only', tone: 'moving' },
  'one-write': { text: 'one outward write', tone: 'you' },
  code: { text: 'writes code', tone: 'you' },
  'as-you': { text: 'runs as you', tone: 'you' },
}
export const tierTag = (tier: string): TierTag | null => TIER_TAG[tier] ?? null

const byStart = (left: RunRow, right: RunRow) => (left.startedAt ?? '').localeCompare(right.startedAt ?? '')

export const groupRuns = (runs: readonly RunRow[]) => ({
  now: runs.filter((run) => run.state === 'running').sort(byStart),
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
  return running.length >= atOnce ? `waits for a free session${machine ? ` on ${machine.name}` : ''}, ${atOnce} at once` : 'starts within a minute'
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

export const everyText = (ms: number): string => {
  if (ms < MINUTE) return `every ${Math.round(ms / SECOND)} s`
  const minutes = Math.round(ms / MINUTE)
  if (minutes === 1) return 'every minute'
  if (ms < HOUR || ms % HOUR !== 0) return `every ${minutes} minutes`
  return ms === HOUR ? 'every hour' : `every ${ms / HOUR} hours`
}

export interface Line {
  tone: Tone
  title: string
  detail: string
}

export const timerLine = (timer: TimerRow, now: number, more = ''): Line => {
  const [missed] = missedTimers([timer], now)
  const last = timer.lastAt ? `last tick ${agoText(timer.lastAt, now)}` : 'no tick yet'
  if (missed) return { tone: 'stopped', title: missedText(missed), detail: joined([last, `should tick ${everyText(timer.everyMs)}`, 'also in the Inbox', more]) }
  if (timer.error) return { tone: 'stopped', title: `${timer.label}: the last tick failed`, detail: joined([timer.error, last, more]) }
  if (!timer.running) return { tone: 'waiting', title: timer.label, detail: joined(['off on this server', timer.lastAt && last, more]) }
  const left = timer.nextAt ? Date.parse(timer.nextAt) - now : 0
  return { tone: timer.lastAt ? 'done' : 'waiting', title: timer.label, detail: joined([last, left > 0 ? `next in ${lastedFor(left)}` : 'next now', more]) }
}

export const sortTimers = <T extends TimerRow>(timers: readonly T[], now: number): T[] => {
  const rank = (timer: T) => (timer.error || missedTimers([timer], now).length > 0 ? 0 : timer.running ? 1 : 2)
  return timers.map((timer, at) => ({ timer, at })).sort((left, right) => rank(left.timer) - rank(right.timer) || left.at - right.at).map(({ timer }) => timer)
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
  steps: { name: 'Rebase' | 'Checks' | 'Merge'; state: 'done' | 'now' | 'next' }[]
}

const BEHIND = /behind its base|conflict|claude is merging|working out whether|the checkout is busy/i
const CHECKS = /check/i
const FIRST = /waits for #\d+|your approval|approved/i

// The queue keeps one sentence per PR; it says which of the three steps the PR is at.
const stepsOf = (entry: QueueRow): MergeLine['steps'] => {
  const at = BEHIND.test(entry.note) ? 0 : CHECKS.test(entry.note) ? 1 : /^(queued|trying)/.test(entry.note) ? 0 : 2
  return (['Rebase', 'Checks', 'Merge'] as const).map((name, index) => ({ name, state: index < at ? 'done' : index === at ? 'now' : 'next' }))
}

export const mergeLines = (entries: readonly QueueRow[], now: number): { lines: MergeLine[]; merged: MergeLine[] } => {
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
  const merged = entries
    .filter((entry) => entry.state === 'merged')
    .sort((left, right) => (right.mergedAt ?? '').localeCompare(left.mergedAt ?? ''))
    .map((entry): MergeLine => ({ entry, tone: 'done', pill: 'Merged', detail: entry.mergedAt ? `merged ${clockText(entry.mergedAt, now)}` : entry.note, steps: [] }))
  return { lines: [...lines.sort((left, right) => order(left) - order(right)), ...stopped], merged }
}

export interface RolloutRow {
  id: string
  ticket: string
  repo: string
  number: number
  title: string
  bugTickets: string[]
  state: string
  note: string
  mergedAt: string
  lastCheckAt: string | null
  nextCheckAt: string
}

export const rolloutLine = (rollout: RolloutRow, now: number): Line => {
  const title = joined([`#${rollout.number}`, shortPrTitle(rollout.title)])
  const merged = `merged ${clockText(rollout.mergedAt, now)}`
  if (rollout.state === 'on-demo') return { tone: 'done', title, detail: joined(['on demo', merged]) }
  const next = Date.parse(rollout.nextCheckAt) > now ? `next check ${clockText(rollout.nextCheckAt, now)}` : 'checks again soon'
  if (rollout.state === 'waiting') return { tone: 'moving', title, detail: joined(['not on demo yet', merged, next]) }
  return { tone: 'stopped', title, detail: joined([rollout.note || 'the check does not get through', merged, rollout.state === 'blocked' && next]) }
}

export interface WaitRow {
  ticket: string
  reason: string
  thread: string | null
  since: string
  until: string
  state: 'waiting' | 'answered' | 'timeout'
  reply: { who: string; text: string } | null
}

export const waitLine = (wait: WaitRow, now: number): Line => {
  const title = wait.reason || 'Waiting'
  if (wait.state === 'answered') return { tone: 'you', title, detail: joined([wait.reply ? `${wait.reply.who} answered: ${wait.reply.text}` : 'answered']) }
  if (wait.state === 'timeout') return { tone: 'you', title, detail: `no answer since ${agoText(wait.since, now)}` }
  return { tone: 'waiting', title, detail: joined([`asked ${agoText(wait.since, now)}`, `until ${clockText(wait.until, now)}`]) }
}

export interface DailyRow {
  kind: 'spec-sync' | 'improvements'
  ticket: string
  hours: number[]
  lastAt: string | null
  said: string
  on: boolean
}

export const nextHour = (hours: readonly number[], now: number): number | null => {
  const at = (day: number, hour: number) => {
    const date = new Date(now)
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + day, hour).getTime()
  }
  return [0, 1].flatMap((day) => hours.map((hour) => at(day, hour))).filter((slot) => slot > now).sort((left, right) => left - right)[0] ?? null
}

const hoursText = (hours: readonly number[]) => {
  const sorted = [...hours].sort((left, right) => left - right)
  const step = sorted.length > 2 ? sorted[1] - sorted[0] : 0
  if (step > 0 && sorted.length * step === 24) return `every ${step} hours`
  return `daily at ${sorted.map((hour) => `${two(hour)}:00`).join(' and ')}`
}

export const dailyLine = (row: DailyRow, now: number): Line => {
  const next = nextHour(row.hours, now)
  const title = runWhat(`job:${row.kind}`)
  if (!row.on) return { tone: 'waiting', title, detail: joined(['not on a schedule: Autopilot is off or there is no Slack channel', row.lastAt && `last ${clockText(row.lastAt, now)}`]) }
  return { tone: 'done', title, detail: joined([hoursText(row.hours), next !== null && `next ${clockText(new Date(next).toISOString(), now)}`, row.lastAt && `last ${clockText(row.lastAt, now)}${row.said && `: ${row.said}`}`]) }
}

export interface MachineRow {
  id: string
  name: string
  // It was asked and did not answer yet.
  checking?: boolean
  reachable: boolean
  problem: string
  downSince: string | null
  cpu: number | null
  freeMemGb: number | null
  freeDiskGb: number | null
  sessions: number
  // Each Claude session there, matched to the app's records; missing while the machine was not asked yet.
  claude?: SessionRow[]
  forInvestigations: boolean
  // Open features and items whose files are there.
  waits: string[]
  // New work goes here while another machine is down.
  takesNew: boolean
  // Only on a machine that checks its VPN, once it was checked.
  vpn?: { up: boolean; since: string }
}

const firstOf = (names: readonly string[], shown = 2) => (names.length <= shown ? names.join(' and ') : `${names.slice(0, shown).join(', ')} and ${names.length - shown} more`)

export const downText = (machine: MachineRow, runs: readonly RunRow[], now: number): { title: string; sub: string } => {
  const cut = runs.filter((run) => run.machine === machine.name && run.state === 'running').length
  return {
    title: `${machine.name} is not answering`,
    sub: joined([machine.downSince && `since ${clockText(machine.downSince, now)}`, machine.problem, cut > 0 && `${cut} run${s(cut)} cut off`, 'its work waits until it is back']),
  }
}

export const machineLine = (machine: MachineRow, runs: readonly RunRow[], now: number): Line & { pill: string } => {
  const here = (state: RunState) => runs.filter((run) => run.machine === machine.name && run.state === state).length
  const [running, queued] = [here('running'), here('queued')]
  const waiting = queued > 0 && `${queued} queued run${s(queued)} wait${queued === 1 ? 's' : ''} for it`
  if (machine.checking) return { tone: 'waiting', title: machine.name, pill: 'Asking…', detail: 'Asking the machine how busy it is' }
  if (!machine.reachable) {
    const since = machine.downSince ? `Unreachable since ${clockText(machine.downSince, now)}` : 'Unreachable'
    const waits = machine.waits.length > 0 && `${firstOf(machine.waits)} wait${machine.waits.length === 1 ? 's' : ''} for it`
    return { tone: 'stopped', title: machine.name, pill: 'Unreachable', detail: joined([since, waits, running > 0 && `${running} run${s(running)} there ${running === 1 ? 'is' : 'are'} picked up again when it answers`, waiting]) }
  }
  const detail = joined([
    `${running} run${s(running)}`,
    machine.cpu !== null && `CPU ${Math.round(machine.cpu * 100)}%`,
    machine.freeMemGb !== null && `${machine.freeMemGb} GB memory free`,
    machine.freeDiskGb !== null && `${machine.freeDiskGb} GB disk free`,
    machine.sessions > 0 && `${machine.sessions} Claude session${s(machine.sessions)}`,
    waiting,
    machine.forInvestigations && 'investigations run here',
    machine.takesNew && 'new work goes here for now',
    machine.problem,
  ])
  return { tone: machine.problem ? 'you' : 'done', title: machine.name, pill: machine.problem ? 'Needs a look' : 'Up', detail }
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

export const measureLines = ({ thisWeek, lastWeek }: WeekAnswer): MeasureLine[] => {
  const line = (name: string, say: (week: Measures) => string, more: string, bad = false): MeasureLine => ({ tone: bad ? 'you' : say(thisWeek) === NOTHING ? 'waiting' : 'done', name, value: say(thisWeek), detail: joined([more, `last week: ${say(lastWeek)}`]) })
  const demo = ({ demoChecks, demoFailed }: Measures) => (demoChecks > 0 ? percentOf(demoFailed, demoChecks) : NOTHING)
  const { accepted, offered, reopened, reverted } = thisWeek.proposals
  const wrong = [reopened > 0 && `${reopened} later reopened`, reverted > 0 && `${reverted} later reverted`].filter(Boolean).join(', ')
  return [
    line('Ticket to merged', (week) => orNone(week.leadMs, daysFor), 'from the new ticket to its merge, the middle PR'),
    line('Proposals accepted', (week) => (week.proposals.offered > 0 ? `${week.proposals.accepted} of ${week.proposals.offered}` : NOTHING), offered > 0 ? wrong || (accepted > 0 ? 'none later reopened or reverted' : 'you said no to all of them') : 'what Autopilot asked you', reopened + reverted > 0),
    line('Clicks per PR', (week) => orNone(week.clicksPerPr, roundText), 'from opening to merged, the middle PR'),
    line('Wait in the Inbox', (week) => orNone(week.blockedWaitMs, lastedFor), 'how long a Blocked on you item waits, the middle one'),
    line('Check on demo fail rate', demo, thisWeek.demoChecks > 0 ? `${thisWeek.demoFailed} of ${thisWeek.demoChecks} checks found the bug still there` : 'fixes that did not work on demo'),
    line('Cost per merged PR', (week) => orNone(week.costPerMergedPr, moneyText), `${moneyText(thisWeek.cost)} for ${thisWeek.runs} run${s(thisWeek.runs)} and ${thisWeek.mergedPrs} merge${s(thisWeek.mergedPrs)} in the log of this app`),
    line('Double runs', (week) => String(week.doubleRuns), 'the same work started twice', thisWeek.doubleRuns > 0),
  ]
}

export const pauseText = (autopilot: { paused: string | null; limit: { reached: 'cap' | 'budget' } | null } | null): string => {
  if (!autopilot) return ''
  if (autopilot.paused !== null) return 'Autopilot paused'
  return autopilot.limit ? `Autopilot paused: ${autopilot.limit.reached === 'cap' ? 'daily cap' : 'budget'} reached` : 'Autopilot on'
}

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
