import type { LogEntry } from '../hub/automation'
import { worthShowing } from '../hub/automation'
import { mediaUrl, jobMedia } from '../hub/devtest'
import { JOB_TITLE, type Job, jobSummary } from '../hub/jobs'
import { shortPrTitle } from '../lib/prTitle'
import { STEP_LABEL, type WorkItem } from '../work/work'
import { type EventRow, policyOfEvent, type PolicyRow } from './events'
import type { ItemAction, ItemDetail, ItemTone } from './itemTypes'
import { jobsOfItem } from './items'
import { prFactsOf, type World } from './itemWorld'
import { CHECK_WITHIN_MS, prHref } from './stage'

export interface TimelineRow {
  id: string
  at: string
  tone: ItemTone
  text: string
  detail?: string
  by: 'you' | 'app'
  action?: ItemAction
  // The job whose whole answer can be read here.
  read?: string
  // Set when the row can be undone; the id goes to /api/events/undo.
  undo?: string
  undoneAt?: string | null
  // The Autopilot row that did it, so an undone step can be set to Ask me.
  policy?: PolicyRow
}

export interface FoldedRow {
  row: TimelineRow
  // How many times the same thing happened in a row; `row` is the latest.
  times: number
}

const isQuiet = (row: TimelineRow) => row.tone !== 'moving' && row.undo === undefined

// Thirteen checks that all waited for the same rollout are one line.
export const foldRepeats = (rows: readonly TimelineRow[]): FoldedRow[] =>
  rows.reduce<FoldedRow[]>((folded, row) => {
    const last = folded.at(-1)
    return last && last.row.text === row.text && isQuiet(last.row) && isQuiet(row) ? [...folded.slice(0, -1), { ...last, times: last.times + 1 }] : [...folded, { row, times: 1 }]
  }, [])

export interface SessionHealth {
  percent: number | null
  since: string
  // From 70% on the app offers a fresh lead, which takes a summary along.
  full: boolean
}

export const CONTEXT_TOKENS = 200_000
export const FULL_PERCENT = 70

// A context over the smaller window can only come from the larger one.
export const healthOf = (runs: readonly Pick<EventRow, 'type' | 'at' | 'data'>[], session: string | null, startedAt: string | null): SessionHealth | null => {
  if (!session) return null
  const mine = runs.filter((event) => event.type === 'run.finished' && event.data?.session === session)
  const context = mine.map((event) => Number(event.data?.context)).filter((tokens) => Number.isFinite(tokens) && tokens > 0).at(-1) ?? null
  const since = mine[0]?.at ?? startedAt
  if (since === null) return null
  const percent = context === null ? null : Math.min(100, Math.round((context / (context > CONTEXT_TOKENS ? 1_000_000 : CONTEXT_TOKENS)) * 100))
  return { percent, since, full: percent !== null && percent >= FULL_PERCENT }
}

const openLink = (href: string, label = 'Open'): ItemAction => ({ label, do: 'open', href })
const prOfEvent = (key: string): ItemAction | undefined => {
  const found = /^([^#]+)#(\d+)$/.exec(key)
  return found ? openLink(prHref({ repo: found[1], number: Number(found[2]) })) : undefined
}

const ROLLOUT = { waiting: 'moving', 'on-demo': 'done', blocked: 'stopped', 'gave-up': 'stopped' } as const

// What to look at: the video of the case that failed, or of the whole run.
const videoOf = (job: Job): string | null => {
  const failed = (Array.isArray(job.result?.cases) ? (job.result.cases as { passed?: unknown; media?: unknown }[]) : []).filter((entry) => entry?.passed === false)
  const file = [...failed.flatMap((entry) => jobMedia({ media: entry.media })), ...jobMedia(job.result ?? {})].find((entry) => /\.(webm|mp4)$/i.test(entry.file))?.file
  return file ? mediaUrl(job.id, file) : null
}

const failedCases = (job: Job): string =>
  (Array.isArray(job.result?.cases) ? (job.result.cases as { title?: unknown; passed?: unknown }[]) : [])
    .filter((entry) => entry?.passed === false && typeof entry.title === 'string')
    .map((entry) => entry.title)
    .slice(0, 2)
    .join(', ')

const checkRow = (job: Job): Pick<TimelineRow, 'text' | 'detail'> | null => {
  if (job.kind !== 'verify' || job.state !== 'done' || typeof job.result?.fixed !== 'boolean') return null
  const detail = typeof job.result.detail === 'string' ? job.result.detail : ''
  const failed = failedCases(job)
  return job.result.fixed ? { text: 'Check on demo passed', detail } : { text: 'Check on demo failed', detail: [detail, failed && `failing case: ${failed}`].filter(Boolean).join(' · ') }
}

const jobRow = (job: Job): TimelineRow => {
  const running = job.state === 'queued' || job.state === 'running'
  const failed = job.state === 'failed' || (job.kind === 'verify' && job.result?.fixed === false)
  const url = typeof job.result?.prUrl === 'string' ? /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(job.result.prUrl) : null
  const video = job.kind === 'verify' && job.state === 'done' ? videoOf(job) : null
  const action: ItemAction | undefined = running
    ? { label: 'Watch', do: 'watch', data: { job: job.id } }
    : job.kind === 'devtest' && job.state === 'done'
      ? { label: 'Open the report', do: 'report', data: { job: job.id } }
      : video
        ? openLink(video, 'Watch the video')
      : url
        ? openLink(prHref({ repo: url[1], number: Number(url[2]) }))
        : job.kind === 'verify' && job.state === 'done' && job.result?.fixed !== true
          ? { label: 'Check again', do: 'check', data: { pr: job.input.pr ?? '' } }
          : undefined
  return { id: `job:${job.id}`, at: job.finishedAt ?? job.startedAt ?? job.createdAt, tone: running ? 'moving' : failed && !job.stopped ? 'stopped' : job.kind === 'verify' && typeof job.result?.fixed !== 'boolean' ? 'waiting' : job.kind === 'monitor' && Array.isArray(job.result?.needs) && job.result.needs.length > 0 ? 'you' : 'done', text: JOB_TITLE[job.kind], detail: jobSummary(job), ...checkRow(job), by: job.by, ...(!running && job.answer?.trim() ? { read: job.id } : {}), ...(action ? { action } : {}) }
}

const workRows = (item: WorkItem): TimelineRow[] => {
  const wasIdea = item.kind === 'ticket' && item.messages.some((message) => message.step === 'create-ticket' && !message.failed)
  const steps = item.messages.flatMap((message, at): TimelineRow[] => {
    if (message.role !== 'claude' || !message.step || message.step === 'ask' || (message.step === 'reply' && !message.failed)) return []
    return [{ id: `step:${item.id}:${at}`, at: message.at, tone: message.failed ? 'stopped' : 'done', text: message.step === 'create-ticket' && !message.failed && item.ticket ? (wasIdea ? `Became a feature, ${item.ticket}` : `Created ${item.ticket}`) : `${STEP_LABEL[message.step]}${message.failed ? ' stopped' : ''}`, detail: message.failed ? message.text.split('\n')[0].slice(0, 200) : message.step === 'create-ticket' && wasIdea ? 'created in Linear, you confirmed · same chat, same branch' : undefined, by: 'app' }]
  })
  const running: TimelineRow[] = item.step?.status === 'running' ? [{ id: `now:${item.id}`, at: item.step.startedAt, tone: 'moving', text: STEP_LABEL[item.step.name], by: 'app', action: { label: 'Watch', do: 'watch' } }] : []
  const answered = new Map<string, number>()
  for (const answer of [...item.answers, ...item.planDecisions.answers, ...item.ideaDecisions.answers]) if (answer.sentAt) answered.set(answer.sentAt, (answered.get(answer.sentAt) ?? 0) + 1)
  return [
    { id: `made:${item.id}`, at: item.createdAt, tone: 'done', text: item.kind === 'idea' || wasIdea ? 'Idea started' : item.kind === 'alert' ? 'Investigation opened from the alert' : item.kind === 'task' ? 'Task started' : 'Started', by: 'you' },
    ...steps,
    ...running,
    ...[...answered].map(([at, count]): TimelineRow => ({ id: `answers:${at}`, at, tone: 'done', text: `${count} decision card${count === 1 ? '' : 's'} answered`, by: 'you' })),
    ...(item.check ? [{ id: `check:${item.check.at}`, at: item.check.at, tone: item.check.status === 'agree' ? ('done' as const) : ('you' as const), text: item.check.status === 'agree' ? 'Spec check · no differences' : item.check.status === 'differs' ? `Spec check · ${item.check.differences.length} differences` : 'Spec check could not be read', by: 'app' as const }] : []),
    ...(item.replySentAt ? [{ id: `reply:${item.replySentAt}`, at: item.replySentAt, tone: 'done' as const, text: 'Replied in the alert thread', by: 'you' as const }] : []),
    ...(item.closed ? [{ id: `closed:${item.closed.at}`, at: item.closed.at, tone: 'done' as const, text: 'Closed', detail: item.closed.canceled.length > 0 ? `canceled ${item.closed.canceled.join(', ')}` : undefined, by: 'you' as const }] : []),
  ]
}

const eventRow = (event: EventRow, nameOf: (event: EventRow) => string = () => ''): TimelineRow => ({
  id: `event:${event.id}`,
  at: event.at,
  tone: event.type === 'job.failed' ? 'stopped' : 'done',
  text: event.text,
  ...(nameOf(event) ? { detail: nameOf(event) } : {}),
  by: event.by,
  ...(event.undo ? { undo: event.id, undoneAt: event.undoneAt, ...(policyOfEvent(event) ? { policy: policyOfEvent(event) ?? undefined } : {}) } : {}),
  ...(event.pr ? { action: prOfEvent(event.pr) } : event.url ? { action: openLink(event.url) } : {}),
})

const about = (text: string, ticket: string) => new RegExp(`(^|[^A-Za-z0-9])${ticket}(?![0-9])`, 'i').test(text)
const minute = (at: string) => Math.round(Date.parse(at) / 60_000)

// The log of one project also tells about its bugs; a bug shows only the lines that name it or its PRs.
export const concerns = (view: Pick<ItemDetail, 'id' | 'aliases' | 'kind' | 'ticket' | 'project' | 'workId'>, prs: ReadonlySet<string>) => (event: Pick<EventRow, 'item' | 'ticket' | 'pr' | 'text'>): boolean => {
  if (event.item) return event.item === view.id || view.aliases.includes(event.item)
  if (event.pr) return prs.has(event.pr.toLowerCase())
  if (view.ticket === null) return false
  if (event.ticket === view.ticket) return true
  return view.kind === 'bug' && event.ticket === view.project && about(event.text, view.ticket)
}

// The item's own file and the event log can both tell one thing; the row that can do something stays.
const withoutTwins = (rows: TimelineRow[]): TimelineRow[] =>
  rows.filter((row, at) => !rows.some((other, index) => index !== at && other.text === row.text && Math.abs(minute(other.at) - minute(row.at)) <= 2 && row.tone === 'done' && other.tone === 'done' && (Number(Boolean(other.action ?? other.undo)) > Number(Boolean(row.action ?? row.undo)) || (Boolean(other.action ?? other.undo) === Boolean(row.action ?? row.undo) && index < at && other.id.split(':')[0] !== row.id.split(':')[0]))))

const tellsMerge = (text: string, merge: string) => /merged/i.test(text) && text.includes(merge.split(' ')[0]) && !/not merged/i.test(text)

export const timelineOf = (world: World, view: ItemDetail, events: readonly EventRow[], log: readonly LogEntry[], bugPrs: readonly { repo: string; number: number }[] = []): TimelineRow[] => {
  const item = view.workId ? world.work.find((candidate) => candidate.id === view.workId) : undefined
  const rows = view.rows.filter((row) => row.kind === 'pr')
  const mine = [...rows.map((row) => ({ repo: row.repo ?? '', number: row.number ?? 0 })), ...bugPrs]
  const keys = new Set(mine.map((pr) => `${pr.repo}#${pr.number}`.toLowerCase()))
  const isMine = concerns(view, keys)
  const jobs = jobsOfItem(world, view).filter((job) => job.kind !== 'chat' && job.kind !== 'replies' && !(view.kind === 'feature' && ['investigate', 'fix', 'handover', 'verify', 'research', 'build'].includes(job.kind)))
  const prs = world.projects.flatMap((project) => project.prs).filter((pr, index, all) => keys.has(`${pr.repo}#${pr.number}`.toLowerCase()) && all.findIndex((other) => other.repo === pr.repo && other.number === pr.number) === index)
  const merges = prs.flatMap((pr): TimelineRow[] => (pr.state === 'merged' && pr.mergedAt ? [{ id: `merge:${pr.repo}#${pr.number}`, at: pr.mergedAt, tone: 'done', text: `#${pr.number} merged`, detail: shortPrTitle(pr.title), by: 'app', action: openLink(prHref(pr)) }] : []))
  const rollouts = prs.flatMap((pr): TimelineRow[] => {
    const rollout = prFactsOf(world, null, pr).rollout
    const at = world.rollouts.findLast((candidate) => candidate.number === pr.number && candidate.repo === pr.repo)?.lastCheckAt
    if (!rollout || !at || world.now - Date.parse(at) > 30 * CHECK_WITHIN_MS) return []
    return [{ id: `rollout:${pr.repo}#${pr.number}`, at, tone: ROLLOUT[rollout.state], text: rollout.state === 'on-demo' ? `#${pr.number} is on demo` : `#${pr.number} is not on demo yet`, detail: rollout.note, by: 'app' }]
  })
  const wait = world.waits.find((candidate) => candidate.ticket === view.ticket)
  const waits: TimelineRow[] = wait
    ? [
        { id: `wait:${wait.since}`, at: wait.since, tone: wait.state === 'waiting' ? 'waiting' : 'done', text: `Waiting: ${wait.reason}`, by: 'you', ...(wait.thread ? { action: openLink(wait.thread, 'Open the thread') } : {}) },
        ...(wait.reply ? [{ id: `answer:${wait.reply.at}`, at: wait.reply.at, tone: 'you' as const, text: `${wait.reply.who} answered`, detail: wait.reply.text, by: 'app' as const, ...(wait.thread ? { action: openLink(wait.thread, 'Open the thread') } : {}) }] : []),
      ]
    : []
  // A line that has only a number says the name under it.
  const nameOf = (event: EventRow): string => {
    if (event.pr) return shortPrTitle(prs.find((pr) => `${pr.repo}#${pr.number}`.toLowerCase() === event.pr?.toLowerCase())?.title ?? '')
    const named = (event.text.match(/[A-Z][A-Z0-9]*-\d+/g) ?? []).find((id) => id !== view.ticket)
    const name = named ? (view.children.find((child) => child.ticket === named)?.title ?? view.tickets.find((ticket) => ticket.id === named)?.title ?? '') : ''
    return event.text.includes(name) ? '' : name
  }
  // A job has a row of its own, which also knows its video and what to do next.
  const shown = new Set(jobs.map((job) => job.id))
  const said = events.filter((event) => isMine(event) && !(event.type.startsWith('job.') && shown.has(String(event.data?.job)))).map((event) => eventRow(event, nameOf))
  // Newer log lines are events too, word for word; older ones exist only in the log.
  const known = new Set(said.map((row) => `${minute(row.at)} ${row.text}`))
  const logged = log.filter((entry) => worthShowing(entry) && isMine({ ticket: entry.ticket, text: entry.text })).filter((entry) => ![-1, 0, 1].some((off) => known.has(`${minute(entry.at) + off} ${entry.text}`)))
  const loggedRows = logged.map((entry, index): TimelineRow => ({ id: `log:${entry.at}:${index}`, at: entry.at, tone: 'done', text: entry.text, by: 'app', ...(entry.url ? { action: openLink(entry.url) } : {}) }))
  const outside: TimelineRow[] = view.source === 'started outside the app' ? [{ id: 'outside', at: prs.map((pr) => pr.mergedAt ?? '').filter(Boolean).sort()[0] ?? new Date(0).toISOString(), tone: 'done', text: `Tracked from ${rows.length} PR${rows.length === 1 ? '' : 's'}`, detail: 'started outside the app, so there was no Understand run', by: 'you' }] : []
  // A skip you pressed is an event of its own; Off skips it with nobody's click, so the history says it here.
  const skip = view.demoCheck?.skipped
  const skipped: TimelineRow[] = skip?.by === 'setting' ? [{ id: `skipped:${view.id}`, at: skip.at, tone: 'done', text: 'Verify skipped: the demo check is Off', ...(skip.why ? { detail: skip.why } : {}), by: 'app' }] : []
  const all = [...(item ? workRows(item) : []), ...skipped, ...jobs.map(jobRow), ...merges.filter((row) => ![...said, ...loggedRows].some((other) => tellsMerge(other.text, row.text))), ...rollouts, ...waits, ...said, ...loggedRows, ...outside]
  return withoutTwins(all.sort((left, right) => right.at.localeCompare(left.at)))
}
