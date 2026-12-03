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
}

export interface FoundRequest {
  id: string | null
  title: string
  detail: string
  link: string
  status: RequestStatus
  update: string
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
    return [{ id: text(item.id) || null, title, detail: text(item.detail).slice(0, 1200), link: text(item.link).slice(0, 400), status, update: text(item.update).slice(0, 400) }]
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

export const sections = (items: Improvement[]): { active: Improvement[]; closed: Improvement[]; ignored: Improvement[] } => {
  const fresh = (item: Improvement) => (item.news === null ? 1 : 0)
  const open = items.filter((item) => !item.ignored)
  return {
    active: open.filter((item) => item.status === 'todo' || item.status === 'undecided').sort((a, b) => fresh(a) - fresh(b) || (a.status === b.status ? 0 : a.status === 'todo' ? -1 : 1)),
    closed: open.filter((item) => item.status === 'built' || item.status === 'declined'),
    ignored: items.filter((item) => item.ignored),
  }
}
