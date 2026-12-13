import { untrusted } from '../lib/untrusted'

export type RequestStatus = 'todo' | 'undecided' | 'built' | 'declined'

export interface Improvement {
  id: string
  title: string
  detail: string
  link: string
  status: RequestStatus
  ignored: boolean
  news: 'new' | 'updated' | null
  update: string
  firstSeenAt: string
  updatedAt: string
  research: string | null
  researchedAt: string | null
  prUrl: string | null
  waitingSince?: string | null
}

export interface FoundRequest {
  id: string | null
  title: string
  detail: string
  link: string
  status: RequestStatus
  update: string
  lastReplyAt: string
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const STATUS: Record<string, RequestStatus> = { todo: 'todo', asked: 'todo', undecided: 'undecided', built: 'built', done: 'built', declined: 'declined' }

export const parseFound = (result: Record<string, unknown> | null): FoundRequest[] => {
  const items = Array.isArray(result?.items) ? result.items : []
  return items.flatMap((entry: unknown): FoundRequest[] => {
    if (typeof entry !== 'object' || entry === null) return []
    const item = entry as Record<string, unknown>
    const status = STATUS[text(item.status)]
    const title = (text(item.title) || text(item.text)).slice(0, 160)
    if (!status || !title) return []
    return [{ id: text(item.id) || null, title, detail: text(item.detail).slice(0, 1200), link: text(item.link).slice(0, 400), status, update: text(item.update).slice(0, 400), lastReplyAt: text(item.lastReplyAt).slice(0, 40) }]
  })
}

const numberOf = (id: string): number => Number(/^I-(\d+)$/.exec(id)?.[1] ?? 0)

export const mergeFound = (known: Improvement[], found: FoundRequest[], now: string): Improvement[] => {
  let next = known.reduce((highest, item) => Math.max(highest, numberOf(item.id)), 0)
  const merged = [...known]
  for (const request of found) {
    const position = request.id === null ? -1 : merged.findIndex((item) => item.id === request.id)
    if (position < 0) {
      next += 1
      merged.push({ id: `I-${next}`, title: request.title, detail: request.detail, link: request.link, status: request.status, ignored: false, news: 'new', update: '', firstSeenAt: now, updatedAt: now, research: null, researchedAt: null, prUrl: null })
      continue
    }
    const before = merged[position]
    const waiting = before.waitingSince ?? null
    const repliedSince = waiting !== null && request.lastReplyAt !== '' && Date.parse(request.lastReplyAt) > Date.parse(waiting)
    if (waiting !== null && !repliedSince) {
      merged[position] = { ...before, title: request.title, detail: request.detail || before.detail, link: request.link || before.link, status: request.status }
      continue
    }
    if (repliedSince) {
      merged[position] = { ...before, title: request.title, detail: request.detail || before.detail, link: request.link || before.link, status: request.status, waitingSince: null, news: 'updated', update: request.update || 'New replies in the Slack thread.', updatedAt: now }
      continue
    }
    const moved = before.status !== request.status
    const changed = moved || request.update !== ''
    merged[position] = {
      ...before,
      title: request.title,
      detail: request.detail || before.detail,
      link: request.link || before.link,
      status: request.status,
      news: changed && !before.ignored ? (before.news ?? 'updated') : before.news,
      update: changed ? request.update || `Was "${STATUS_LABEL[before.status]}", now "${STATUS_LABEL[request.status]}".` : before.update,
      updatedAt: changed ? now : before.updatedAt,
    }
  }
  return merged
}

export const STATUS_LABEL: Record<RequestStatus, string> = { todo: 'To do', undecided: 'Undecided', built: 'Built', declined: 'Declined' }

export const knownForPrompt = (known: Improvement[]): string =>
  known.length === 0 ? '' : known.map((item) => `- ${item.id} [${item.status}${item.ignored ? ', Matan is not interested' : ''}] ${item.title}${item.link ? ` (${item.link})` : ''}`).join('\n')

export type ImprovementStage = 'researching' | 'building' | 'pr' | 'researched' | 'failed' | 'open'

interface StageJob {
  kind: string
  subject: string
  state: 'queued' | 'running' | 'done' | 'failed'
  stopped?: boolean
}

export const jobsOfImprovement = <J extends StageJob>(id: string, jobs: J[]): J[] => jobs.filter((job) => (job.kind === 'research' || job.kind === 'build') && job.subject === id)

export const stageOf = (item: Pick<Improvement, 'id' | 'research' | 'prUrl'>, jobs: StageJob[]): ImprovementStage => {
  const mine = jobsOfImprovement(item.id, jobs)
  const working = mine.findLast((job) => job.state === 'queued' || job.state === 'running')
  if (working) return working.kind === 'build' ? 'building' : 'researching'
  const last = mine.at(-1)
  if (last?.state === 'failed' && !last.stopped) return 'failed'
  if (item.prUrl) return 'pr'
  return item.research ? 'researched' : 'open'
}

export const STAGE_TEXT: Record<ImprovementStage, string> = { researching: 'Claude is researching…', building: 'Claude is building it…', pr: 'Pull request open', researched: 'Research ready', failed: 'The last run failed', open: '' }

export const sections = (items: Improvement[]): { active: Improvement[]; waiting: Improvement[]; closed: Improvement[]; ignored: Improvement[] } => {
  const fresh = (item: Improvement) => (item.news === null ? 1 : 0)
  const isWaiting = (item: Improvement) => !item.ignored && (item.waitingSince ?? null) !== null && (item.status === 'todo' || item.status === 'undecided')
  const open = items.filter((item) => !item.ignored && !isWaiting(item))
  return {
    waiting: items.filter(isWaiting),
    active: open.filter((item) => item.status === 'todo' || item.status === 'undecided').sort((a, b) => fresh(a) - fresh(b) || (a.status === b.status ? 0 : a.status === 'todo' ? -1 : 1)),
    closed: open.filter((item) => item.status === 'built' || item.status === 'declined'),
    ignored: items.filter((item) => item.ignored),
  }
}

const RESEARCH_SHOWN = 1500

const STAGE_FOR_ORCHESTRATOR: Record<ImprovementStage, string> = {
  researching: 'a research run is in progress',
  building: 'a Claude agent is building it now',
  pr: 'built by a Claude agent, pull request open',
  researched: 'researched, not built',
  failed: 'the last research or build run failed',
  open: 'not researched, not built',
}

const forOrchestrator = (item: Improvement, jobs: StageJob[]): string => {
  const stage = stageOf(item, jobs)
  const head = `- ${item.id} [${STATUS_LABEL[item.status]}; ${STAGE_FOR_ORCHESTRATOR[stage]}${item.ignored ? '; Matan is not interested' : ''}] ${item.title}`
  const lines = [head, item.detail ? `  Asked: ${item.detail}` : '', item.link ? `  Source: ${item.link}` : '', item.prUrl ? `  Pull request: ${item.prUrl}` : '']
  const research = item.research && !item.ignored && item.status !== 'declined' ? item.research.trim() : ''
  const shown = research.length > RESEARCH_SHOWN ? `${research.slice(0, RESEARCH_SHOWN)}\n[research cut here; Matan has the full text in the app]` : research
  return [...lines.filter(Boolean), shown ? `  Research:\n${shown.replace(/^/gm, '    ')}` : ''].filter(Boolean).join('\n')
}

export const improvementsForOrchestrator = (items: Improvement[], jobs: StageJob[]): string =>
  items.length === 0
    ? ''
    : [
        `<improvement-requests count="${items.length}">`,
        'Requests for improvements that people made on this project, kept as a list in the app. Research and builds on them are run by the app with separate Claude agents, not by you; this is their state now.',
        untrusted('requests from Slack', items.map((item) => forOrchestrator(item, jobs)).join('\n')),
        '</improvement-requests>',
      ].join('\n')

export type ImprovementColumn = 'todo' | 'understanding' | 'building' | 'demo' | 'devtest' | 'done'

export const IMPROVEMENT_COLUMNS: { column: ImprovementColumn; title: string; hint: string }[] = [
  { column: 'todo', title: 'To do', hint: 'Asked for in Slack; nobody looked into it yet' },
  { column: 'understanding', title: 'Understanding', hint: 'Claude researches it, or the research waits for you' },
  { column: 'building', title: 'Building', hint: 'Claude builds it, or its pull request is open' },
  { column: 'demo', title: 'Merged, on the way to demo', hint: 'The pull request is merged; it must reach demo' },
  { column: 'devtest', title: 'Dev test on demo', hint: 'On demo; dev test it with Playwright' },
  { column: 'done', title: 'Done', hint: 'Built, and the dev test passed' },
]

interface ColumnJob extends StageJob {
  result?: Record<string, unknown> | null
}

const devtestPassed = (job: ColumnJob | undefined): boolean => {
  if (!job || job.state !== 'done' || !job.result) return false
  const failed = typeof job.result.failed === 'number' ? job.result.failed : 0
  const bugs = Array.isArray(job.result.bugs) ? job.result.bugs.length : 0
  return failed === 0 && bugs === 0
}

export const lastDevtestOf = <J extends ColumnJob>(id: string, jobs: J[]): J | undefined => jobs.findLast((job) => job.kind === 'devtest' && job.subject === id)

export const prNumbersOf = (item: Pick<Improvement, 'prUrl' | 'detail' | 'update'>): number[] => {
  const own = /\/pull\/(\d+)/.exec(item.prUrl ?? '')?.[1]
  const mentioned = [...`${item.detail} ${item.update}`.matchAll(/(?:#|\/pull\/)(\d{3,7})\b/g)].map((found) => found[1])
  return [...new Set([own, ...mentioned].filter((value): value is string => value !== undefined).map(Number))]
}

type PrState = 'open' | 'closed' | 'merged' | null

export const combinedPrState = (states: PrState[]): PrState => {
  const known = states.filter((state): state is Exclude<PrState, null> => state !== null && state !== 'closed')
  if (known.length === 0) return states.includes('closed') ? 'closed' : null
  return known.every((state) => state === 'merged') ? 'merged' : 'open'
}

export const improvementColumn = (item: Pick<Improvement, 'id' | 'research' | 'prUrl' | 'status'>, jobs: ColumnJob[], prState: PrState, onDemo: boolean): ImprovementColumn => {
  const stage = stageOf(item, jobs)
  if (devtestPassed(lastDevtestOf(item.id, jobs))) return 'done'
  if (item.prUrl && prState === 'merged') return onDemo ? 'devtest' : 'demo'
  if (stage === 'building' || (item.prUrl && prState !== 'closed')) return 'building'
  if (stage === 'researching' || stage === 'researched') return 'understanding'
  if (item.status === 'built') return 'done'
  return 'todo'
}

const PAST_DEV_TEST = /ready for qa|in qa|done|cancel/i

export const moveOffer = (report: { failed: number; bugs: readonly unknown[] } | null, ticketState: string | null): string[] =>
  report && report.failed === 0 && report.bugs.length === 0 && ticketState && !PAST_DEV_TEST.test(ticketState) ? ['Ready for QA', 'Done'] : []

// The ticket its build opened, once there is one.
export const ticketOf = (item: Pick<Improvement, 'id'>, jobs: readonly { kind: string; subject: string; result?: Record<string, unknown> | null }[]): string => {
  const built = jobs.findLast((job) => job.kind === 'build' && job.subject === item.id && typeof job.result?.ticket === 'string' && job.result.ticket !== '')
  return typeof built?.result?.ticket === 'string' ? built.result.ticket : ''
}
