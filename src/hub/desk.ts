import { attentionOf } from './attention'
import { bugOutcome, parseDevtest } from './devtest'
import type { HubProject } from './hub'
import { prLink } from './hub'
import { isFinished } from './hubFold'
import { type Improvement, stageOf } from './improvements'
import { WORKING_TEXT } from './automation'
import { isChatAbout, JOB_TITLE, type JobKind } from './jobs'
import { snoozeNote } from './snooze'

export type DeskKind = 'pr' | 'bug' | 'improvement' | 'orchestrator' | 'investigation' | 'work' | 'devtest' | 'wait'

export type SourceState = 'you' | 'working' | 'news' | 'idle' | 'handled'

export interface DeskCandidate {
  key: string
  kind: DeskKind
  project: string
  code: string
  title: string
  href: string
  state: SourceState
  note: string
  at: string
  area?: DeskArea
  coveredBy?: string
}

export type DeskArea = 'escalation' | 'production' | 'other'

export type DeskGroup = 'you' | 'new' | 'working' | 'ignored' | 'parked'

export interface DeskItem {
  key: string
  page?: string
  kind: DeskKind
  project: string
  code: string
  title: string
  href: string
  group: DeskGroup
  note: string
  fresh: boolean
  sig: string
  at: string
  snoozed: boolean
  snoozedUntil?: string
  area: DeskArea
}

export interface DeskMark {
  touched?: string
  seen?: string
  done?: string
  ignored?: string
  snoozed?: string
}

export interface DeskMarks {
  since: string
  marks: Record<string, DeskMark>
  areas?: Record<string, DeskArea>
}

export const sigOf = (candidate: Pick<DeskCandidate, 'state' | 'note' | 'at'>): string => `${candidate.state}|${candidate.note}|${candidate.at}`

const GROUP_ORDER: Record<DeskGroup, number> = {
  you: 0,
  new: 1,
  working: 2,
  ignored: 3,
  parked: 4,
}

export const buildDesk = (candidates: DeskCandidate[], stored: DeskMarks, now: Date, projectOrder: string[] = []): DeskItem[] => {
  const rank = (project: string) => (project === '' ? projectOrder.length + 1 : projectOrder.includes(project) ? projectOrder.indexOf(project) : projectOrder.length)
  const items: DeskItem[] = []
  const onDesk = new Set(candidates.filter((candidate) => candidate.state !== 'handled').map((candidate) => candidate.key))
  for (const candidate of candidates) {
    if (candidate.state === 'handled') continue
    if (candidate.coveredBy && onDesk.has(candidate.coveredBy)) continue
    const mark = stored.marks[candidate.key] ?? {}
    const sig = sigOf(candidate)
    if (mark.done === sig) continue
    const unseen = mark.seen !== sig
    const isNews = candidate.state === 'news' && unseen && candidate.at > stored.since
    const active = candidate.state === 'you' || candidate.state === 'working' || isNews
    const snoozed = mark.snoozed !== undefined && Date.parse(mark.snoozed) > now.getTime()
    const ignored = mark.ignored === sig
    if (!active && !mark.touched && !snoozed && !ignored) continue
    const group: DeskGroup = snoozed ? 'parked' : ignored ? 'ignored' : candidate.state === 'working' ? 'working' : active ? 'you' : 'parked'
    items.push({
      key: candidate.key,
      kind: candidate.kind,
      project: candidate.project,
      code: candidate.code,
      title: candidate.title,
      href: candidate.href,
      group,
      note: snoozed && mark.snoozed ? snoozeNote(mark.snoozed, now) : candidate.note,
      fresh: group === 'you' && unseen,
      sig,
      at: candidate.at,
      snoozed,
      ...(snoozed && mark.snoozed ? { snoozedUntil: mark.snoozed } : {}),
      area: candidate.area ?? 'other',
    })
  }
  return items
    .map((item, position) => ({ item, position }))
    .sort(
      (left, right) =>
        rank(left.item.project) - rank(right.item.project) ||
        GROUP_ORDER[left.item.group] - GROUP_ORDER[right.item.group] ||
        Number(right.item.fresh) - Number(left.item.fresh) ||
        left.position - right.position,
    )
    .map(({ item }) => item)
}

const PR_NOTE: Partial<Record<string, string>> = {
  asks: 'Claude asks you',
  changed: 'changed since your review',
  ready: 'ready for review',
  review: 'review in progress',
  claude: 'Claude is working',
  ordering: 'ordering the changes',
  queued: 'in the merge queue',
}

export const prCandidates = (projects: HubProject[]): DeskCandidate[] =>
  projects
    .filter((project) => !isFinished(project))
    .flatMap((project) =>
      project.prs.map((pr): DeskCandidate => {
        const attention = attentionOf(pr.status)
        const state: SourceState =
          attention === 'you' || attention === 'you-now' ? 'you' : attention === 'machine' ? 'working' : attention === 'settled' ? 'handled' : pr.state === 'open' ? 'idle' : 'handled'
        return {
          key: `pr:${pr.repo}#${pr.number}`,
          kind: 'pr',
          project: project.ticket,
          code: `#${pr.number}`,
          title: pr.title,
          href: prLink(pr),
          state,
          note: PR_NOTE[pr.status] ?? pr.status,
          at: '',
        }
      }),
    )

interface DeskJob {
  id: string
  ticket: string
  kind: string
  subject: string
  input: Record<string, string>
  state: 'queued' | 'running' | 'done' | 'failed'
  stopped?: boolean
  createdAt: string
  finishedAt: string | null
  result: Record<string, unknown> | null
  dismissed?: string[]
}

export const bugHref = (ticket: string, jobId: string, index: number): string => `?project=${encodeURIComponent(ticket)}&bug=${jobId}.${index}`

export const ticketBugHref = (project: string, bug: string): string => `?project=${encodeURIComponent(project)}&ticket=${encodeURIComponent(bug)}`

export const TICKET_BUG_KINDS = new Set(['investigate', 'fix', 'handover', 'verify'])

const laneOf = (job: Pick<DeskJob, 'kind' | 'subject' | 'input'>): string => (job.kind === 'verify' ? ((job.input.bugs ?? '').split(/[\s,]+/).find(Boolean) ?? job.subject) : job.subject)

export const ticketBugCandidates = (jobs: (DeskJob & { needsYou: boolean; summary: string })[], finished: ReadonlySet<string>, titles: Readonly<Record<string, string>>): DeskCandidate[] => {
  const latest = new Map<string, (typeof jobs)[number]>()
  for (const job of jobs) if (TICKET_BUG_KINDS.has(job.kind) && !finished.has(job.ticket)) latest.set(`${job.ticket}:${laneOf(job)}`, job)
  return [...latest.values()].map((job): DeskCandidate => {
    const bug = laneOf(job)
    const running = job.state === 'queued' || job.state === 'running'
    return {
      key: `tbug:${bug}`,
      kind: 'bug',
      project: job.ticket,
      code: bug,
      title: titles[bug] ?? bug,
      href: ticketBugHref(job.ticket, bug),
      state: running ? 'working' : job.needsYou ? 'you' : 'idle',
      note: running ? (job.state === 'queued' ? 'waiting to start' : (WORKING_TEXT[job.kind] ?? 'Claude is working')) : `${JOB_TITLE[job.kind as JobKind] ?? job.kind}: ${job.summary}`,
      at: running ? job.createdAt : (job.finishedAt ?? job.createdAt),
    }
  })
}

export const bugCandidates = (jobs: DeskJob[], finished: ReadonlySet<string>): DeskCandidate[] => {
  const latest = new Map<string, DeskJob>()
  for (const job of jobs) if (job.kind === 'devtest' && !finished.has(job.ticket)) latest.set(`${job.ticket}:${job.subject}`, job)
  return [...latest.values()].flatMap((job): DeskCandidate[] => {
    const ticketJobs = jobs.filter((other) => other.ticket === job.ticket)
    if (job.state === 'queued' || job.state === 'running')
      return [
        {
          key: `devtest:${job.id}`,
          kind: 'devtest',
          project: job.ticket,
          code: job.subject,
          title: 'Dev test',
          href: `?project=${encodeURIComponent(job.ticket)}`,
          state: 'working',
          note: job.state === 'queued' ? 'waiting to start' : 'dev testing',
          at: job.createdAt,
        },
      ]
    if (job.state !== 'done' || job.stopped) return []
    const report = parseDevtest(job.result)
    if (!report) return []
    return report.bugs.map((bug, index): DeskCandidate => {
      const base = {
        key: `bug:${job.id}.${index}`,
        kind: 'bug' as const,
        project: job.ticket,
        code: job.subject,
        title: bug.summary || bug.title,
        href: bugHref(job.ticket, job.id, index),
      }
      const outcome = bugOutcome(
        bug.title,
        job.dismissed ?? [],
        ticketJobs.map((other) => ({ ...other, input: other.input })),
      )
      if (outcome.state === 'created' || outcome.state === 'dismissed') return { ...base, state: 'handled', note: '', at: '' }
      if (outcome.state === 'creating')
        return {
          ...base,
          state: 'working',
          note: 'creating the ticket',
          at: '',
        }
      const chat = ticketJobs.findLast((other) => isChatAbout(bug.title, { ...other, kind: other.kind as JobKind }))
      if (chat && (chat.state === 'queued' || chat.state === 'running'))
        return {
          ...base,
          state: 'working',
          note: 'Claude is answering',
          at: chat.createdAt,
        }
      if (chat && chat.state === 'done')
        return {
          ...base,
          state: 'you',
          note: 'answer ready',
          at: chat.finishedAt ?? chat.createdAt,
        }
      if (outcome.state === 'failed') return { ...base, state: 'you', note: 'the ticket failed', at: '' }
      return {
        ...base,
        state: 'you',
        note: 'ticket or not a bug?',
        at: job.finishedAt ?? '',
      }
    })
  })
}

export const improvementHref = (ticket: string, id: string): string => `?project=${encodeURIComponent(ticket)}&improvement=${encodeURIComponent(id)}`

const GITHUB_PR = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/

const prKeyOf = (url: string | null | undefined): Pick<DeskCandidate, 'coveredBy'> => {
  const match = url ? GITHUB_PR.exec(url) : null
  return match ? { coveredBy: `pr:${match[1]}#${match[2]}` } : {}
}

export const improvementCandidates = (ticket: string, items: Improvement[], jobs: DeskJob[]): DeskCandidate[] =>
  items.map((item): DeskCandidate => {
    const base = {
      key: `imp:${ticket}:${item.id}`,
      kind: 'improvement' as const,
      project: ticket,
      code: 'Improvement',
      title: item.title,
      href: improvementHref(ticket, item.id),
    }
    if (item.ignored || item.status === 'built' || item.status === 'declined') return { ...base, state: 'handled', note: '', at: '' }
    const stage = stageOf(item, jobs)
    if (stage === 'researching')
      return {
        ...base,
        state: 'working',
        note: 'Claude is researching',
        at: '',
      }
    if (stage === 'building')
      return {
        ...base,
        state: 'working',
        note: 'Claude is building it',
        at: '',
      }
    if (stage === 'failed') return { ...base, state: 'you', note: 'the last run failed', at: '' }
    if (item.news === 'new')
      return {
        ...base,
        state: 'you',
        note: 'new from Slack',
        at: item.updatedAt,
      }
    if (item.news === 'updated')
      return {
        ...base,
        state: 'you',
        note: 'updated in Slack',
        at: item.updatedAt,
      }
    if (stage === 'researched')
      return {
        ...base,
        state: 'you',
        note: 'research ready, decide',
        at: item.researchedAt ?? '',
      }
    if (stage === 'pr') return { ...base, state: 'you', note: 'pull request open', at: item.prUrl ?? '', ...prKeyOf(item.prUrl) }
    return {
      ...base,
      state: 'idle',
      note: 'to do',
      at: '',
    }
  })

interface OrchestratorLike {
  ticket: string
  running: boolean
  messages: {
    role: 'me' | 'claude'
    text: string
    at: string
    failed?: boolean
  }[]
}

export const orchestratorHref = (ticket: string): string => `?project=${encodeURIComponent(ticket)}&orchestrator=1`

export const orchestratorCandidate = (view: OrchestratorLike): DeskCandidate | null => {
  const last = view.messages.at(-1)
  const question = view.messages.findLast((message) => message.role === 'me')?.text ?? ''
  const base = {
    key: `orch:${view.ticket}`,
    kind: 'orchestrator' as const,
    project: view.ticket,
    code: 'Orchestrator',
    title: question ? `“${question.slice(0, 120)}”` : 'Orchestrator',
  }
  if (view.running)
    return {
      ...base,
      href: orchestratorHref(view.ticket),
      state: 'working',
      note: 'answering',
      at: last?.at ?? '',
    }
  if (!last) return null
  if (last.role === 'claude')
    return {
      ...base,
      href: orchestratorHref(view.ticket),
      state: 'you',
      note: last.failed ? 'the answer failed' : 'answer ready',
      at: last.at,
    }
  return {
    ...base,
    href: orchestratorHref(view.ticket),
    state: 'idle',
    note: 'no answer',
    at: last.at,
  }
}

interface WorkLike {
  id: string
  kind: string
  title: string
  archived: boolean
  running: boolean
  updatedAt: string
  ticket?: string | null
  alert: { next: string } | null
  fix: { verdict: string } | null
  step?: { name: string; status?: string } | null
  links?: readonly { url: string }[]
}

export const STEP_DONE_NOTE: Partial<Record<string, string>> = {
  'task-run': 'Claude finished the task, check it',
  'task-plan': 'plan ready, check it',
  plan: 'plan ready, check it',
  split: 'plan split into slices, review it before the build',
  specify: 'spec ready, check it',
  clarify: 'questions for you',
  'idea-ticket': 'ticket draft ready',
  'resolve-reply': 'reply drafted, send it',
}

const workTurn = (item: WorkLike): Pick<DeskCandidate, 'state' | 'note' | 'at'> => {
  if (item.running) return { state: 'working', note: 'Claude is working', at: item.updatedAt }
  if (item.step?.status === 'error') return { state: 'you', note: 'the last step stopped', at: item.updatedAt }
  if (item.step?.status === 'done') return { state: 'you', note: STEP_DONE_NOTE[item.step.name] ?? 'Claude answered', at: item.updatedAt }
  return { state: 'idle', note: '', at: item.updatedAt }
}

const ESCALATION_CHANNEL = '/archives/C0601301CJV/'

const workArea = (item: WorkLike): DeskArea => (item.kind !== 'alert' ? 'other' : (item.links ?? []).some((link) => link.url.includes(ESCALATION_CHANNEL)) ? 'escalation' : 'production')

export const workCandidates = <W extends WorkLike>(items: W[], stateOf: (item: W) => { label: string; tone: string }): DeskCandidate[] =>
  items.map((item): DeskCandidate => {
    const base = {
      key: `work:${item.id}`,
      kind: item.kind === 'alert' ? ('investigation' as const) : ('work' as const),
      project: item.ticket ?? '',
      code: item.kind === 'alert' ? 'Investigation' : 'Work',
      title: item.title,
      href: `?work=${item.id}`,
      area: workArea(item),
    }
    if (item.archived) return { ...base, state: 'handled', note: '', at: '' }
    if (item.kind !== 'alert') return { ...base, ...workTurn(item) }
    const { label, tone } = stateOf(item)
    return {
      ...base,
      state: tone === 'you' ? 'you' : tone === 'machine' ? 'working' : 'idle',
      note: label,
      at: tone === 'you' ? item.updatedAt : '',
    }
  })

export const deskKeyOf = (search: string): string | null => {
  const params = new URLSearchParams(search)
  const pr = params.get('pr')
  if (pr) return `pr:${pr}`
  const work = params.get('work')
  if (work) return `work:${work}`
  const project = (params.get('project') ?? '').toUpperCase()
  if (!project) return null
  const bug = params.get('bug')
  if (bug) return `bug:${bug}`
  const ticket = params.get('ticket')
  if (ticket) return `tbug:${ticket.toUpperCase()}`
  const improvement = params.get('improvement')
  if (improvement) return `imp:${project}:${improvement}`
  if (params.get('orchestrator')) return `orch:${project}`
  return null
}

export const nextYourTurn = (items: DeskItem[], current: string | null): DeskItem | null => {
  const yours = items.filter((item) => item.group === 'you')
  if (yours.length === 0) return null
  const at = yours.findIndex((item) => item.key === current)
  return yours.find((item, position) => position > at && item.key !== current) ?? yours.find((item) => item.key !== current) ?? null
}

export const stepDesk = (items: DeskItem[], current: string | null, by: 1 | -1): DeskItem | null => {
  if (items.length === 0) return null
  const at = items.findIndex((item) => item.key === current)
  if (at === -1) return by === 1 ? items[0] : items[items.length - 1]
  return items[at + by] ?? null
}

const AREAS: { area: DeskArea; label: string }[] = [
  { area: 'escalation', label: 'R&D escalations' },
  { area: 'production', label: 'Production issues' },
  { area: 'other', label: 'Other' },
]

const areaRank = (area: DeskArea) => AREAS.findIndex((entry) => entry.area === area)

export type ProjectAreas = Record<string, DeskArea>

export const AREA_LABEL: Record<DeskArea, string> = { escalation: 'R&D escalation', production: 'Production issue', other: 'Other' }

const autoAreas = (items: DeskItem[]) => {
  const ofProject = new Map<string, DeskArea>()
  for (const item of items) {
    if (item.project === '') continue
    const before = ofProject.get(item.project) ?? 'other'
    ofProject.set(item.project, areaRank(item.area) < areaRank(before) ? item.area : before)
  }
  return ofProject
}

export const projectArea = (items: DeskItem[], tags: ProjectAreas, project: string): { area: DeskArea; tagged: boolean } => {
  const tag = tags[project]
  return tag ? { area: tag, tagged: true } : { area: autoAreas(items).get(project) ?? 'other', tagged: false }
}

export const shownAreaOf = (items: DeskItem[], tags: ProjectAreas) => {
  const ofProject = autoAreas(items)
  return (item: DeskItem): DeskArea => (item.project === '' ? item.area : (tags[item.project] ?? ofProject.get(item.project) ?? item.area))
}

export const isDeskArea = (value: unknown): value is DeskArea => value === 'escalation' || value === 'production' || value === 'other'

export const PROJECT_CODE = /^[A-Z][A-Z0-9]{0,9}-\d{1,7}$/

export const cleanAreas = (value: unknown): ProjectAreas =>
  value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, DeskArea] => PROJECT_CODE.test(entry[0]) && isDeskArea(entry[1]))) : {}

export const deskAreas = (items: DeskItem[], tags: ProjectAreas = {}): { area: DeskArea; label: string; items: DeskItem[] }[] => {
  const areaOf = shownAreaOf(items, tags)
  return AREAS.map((entry) => ({
    ...entry,
    items: items.filter((item) => areaOf(item) === entry.area),
  })).filter((entry) => entry.items.length > 0)
}

export const inAreaOrder = (items: DeskItem[], tags: ProjectAreas = {}): DeskItem[] => deskAreas(items, tags).flatMap((entry) => entry.items)
