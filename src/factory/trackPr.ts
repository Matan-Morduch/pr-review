import { isEscalation } from '../hub/automation'
import { emptyWork, type WorkItem, type WorkKind } from '../work/work'
import { featureId, type ItemIds, type ItemKind, workItemId } from './ids'

// A pull request you opened by hand, outside the app, made an item so the app carries it through review, merge, demo and close.

export type TrackKind = 'escalation' | 'bug' | 'feature' | 'task'
export type TrackStage = 'review' | 'ship' | 'verify'

export const TRACK_KINDS: { value: TrackKind; label: string }[] = [
  { value: 'escalation', label: 'Escalation' },
  { value: 'bug', label: 'Bug' },
  { value: 'feature', label: 'Feature' },
  { value: 'task', label: 'Task' },
]

export const isTrackKind = (value: unknown): value is TrackKind => TRACK_KINDS.some((kind) => kind.value === value)

export interface TicketFacts {
  id: string
  title: string
  state: string
  stateType: string
  url: string
  labels: string[]
  parent: { id: string; title: string } | null
  related: { id: string; title: string }[]
}

export interface RelatedProject {
  ticket: string
  title: string
  why: 'its parent' | 'related in Linear'
}

export interface TrackView {
  pr: { url: string; state: string; stage: TrackStage | null }
  // Found in the title, the branch or the description.
  ticket: string | null
  found: TicketFacts | null
  kind: TrackKind
  related: RelatedProject[]
  session: { machine: string } | null
  tracked: { id: string; title: string; kind?: ItemKind } | null
  linearError: string | null
}

const BRACKETED = /\[([A-Z][A-Z0-9]{1,9}-\d{1,7})\]/
const IN_TEXT = /\b([A-Z][A-Z0-9]{1,9}-\d{1,7})\b/
const IN_BRANCH = /(?:^|[/_.-])([a-z][a-z0-9]{1,9}-\d{1,7})(?=$|[/_.-])/i
const LINEAR_LINK = /linear\.app\/[^/\s"'<>]+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/

const plain = (html: string) => html.replace(/<[^>]*>/g, ' ')

export const ticketOfPr = ({ title, headRef, body }: { title: string; headRef: string; body: string }): string | null =>
  (BRACKETED.exec(title)?.[1] ?? IN_TEXT.exec(title)?.[1] ?? IN_BRANCH.exec(headRef)?.[1] ?? LINEAR_LINK.exec(body)?.[1] ?? IN_TEXT.exec(plain(body))?.[1])?.toUpperCase() ?? null

export const kindOfTicket = (ticket: Pick<TicketFacts, 'labels'> | null): TrackKind => {
  if (!ticket) return 'task'
  if (isEscalation(ticket.labels)) return 'escalation'
  return ticket.labels.some((label) => /\bbug\b/i.test(label)) ? 'bug' : 'feature'
}

// `state` as the PR page has it: open, draft, merged or closed.
export const stageOfPrState = ({ state, reviewDecision }: { state: string; reviewDecision?: string | null }): TrackStage | null => {
  if (state === 'merged') return 'verify'
  if (state === 'closed') return null
  return state === 'open' && reviewDecision === 'APPROVED' ? 'ship' : 'review'
}

export const STAGE_WORDS: Record<TrackStage, string> = { review: 'Review', ship: 'Ship', verify: 'Verify, waiting for demo' }

export const workStageOf = (kind: WorkKind, stage: TrackStage): string => (kind === 'alert' ? (stage === 'verify' ? 'test' : 'fix') : 'review')

export const closeRuleOf = (kind: TrackKind, ticket: string | null): string => {
  if (!ticket || kind === 'task') return 'There is no ticket to move: Close only ends the item.'
  if (kind === 'escalation') return `An escalation never moves ${ticket} by itself, also after the check on demo: Close asks you to move it to Done.`
  if (kind === 'bug') return `${ticket} moves the way your bugs do after the check on demo; Close asks you about the rest.`
  return `The whole feature is checked on demo once its PRs are merged; Close asks you to move ${ticket}.`
}

interface WorkLike {
  id: string
  kind: WorkKind
  title: string
  ticket: string | null
  archived: boolean
  fix: { pr: string | null; ticket?: string | null } | null
  fixTicket?: { ticket: string } | null
  links: readonly { url: string }[]
  task: { report: { prUrl: string | null } | null } | null
}

interface ProjectLike {
  ticket: string
  title: string
  prs: readonly { repo: string; number: number }[]
}

// Work of Claude on a project. The PR it opened belongs there before GitHub is read again.
interface OpenedBy {
  ticket: string
  result: Record<string, unknown> | null
}

const prOfUrl = (url: unknown) => {
  const found = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(typeof url === 'string' ? url : '')
  return found ? `${found[1]}#${found[2]}`.toLowerCase() : null
}

export const trackedOf = (pr: { repo: string; number: number; ticket: string | null }, work: readonly WorkLike[], projects: readonly ProjectLike[], jobs: readonly OpenedBy[] = []): { id: string; title: string } | null => {
  const key = `${pr.repo}#${pr.number}`.toLowerCase()
  const holds = (item: WorkLike) =>
    [item.fix?.pr, item.task?.report?.prUrl, ...item.links.map((link) => link.url)].some((url) => prOfUrl(url) === key) ||
    (pr.ticket !== null && (item.fixTicket?.ticket ?? item.fix?.ticket ?? item.ticket)?.toUpperCase() === pr.ticket)
  const item = work.find((candidate) => !candidate.archived && holds(candidate))
  if (item) return { id: workItemId(item.id), title: item.title || item.ticket || 'the item' }
  const openedFor = jobs.find((job) => prOfUrl(job.result?.prUrl) === key)?.ticket
  const project = projects.find((candidate) => candidate.prs.some((known) => `${known.repo}#${known.number}`.toLowerCase() === key)) ?? projects.find((candidate) => candidate.ticket === pr.ticket) ?? projects.find((candidate) => candidate.ticket === openedFor)
  return project ? { id: featureId(project.ticket), title: project.title || project.ticket } : null
}

const PAGE_WORD: Partial<Record<ItemKind, string>> = { feature: 'project', bug: 'bug', task: 'task', idea: 'idea' }

// Says what the page is that opens. Without the kind it is a project, the page a ticket has.
export const openText = (kind: ItemKind = 'feature'): string => `Open the ${PAGE_WORD[kind] ?? 'project'}`

// The kind of the page an id opens: a task with a ticket opens the page of that ticket, which is a project.
export const kindOfPage = (ids: Pick<ItemIds, 'items' | 'resolve'>, id: string): ItemKind | undefined => ids.items.get(ids.resolve(id))?.kind

export const relatedOf = (ticket: Pick<TicketFacts, 'parent' | 'related'>, projects: readonly { ticket: string; title: string; tickets: readonly { id: string }[] }[]): RelatedProject[] => {
  const ownerOf = (id: string) => projects.find((project) => project.ticket === id || project.tickets.some((entry) => entry.id === id))
  const found = [...(ticket.parent ? [{ id: ticket.parent.id, why: 'its parent' as const }] : []), ...ticket.related.map((entry) => ({ id: entry.id, why: 'related in Linear' as const }))]
  const seen = new Set<string>()
  return found.flatMap(({ id, why }) => {
    const project = ownerOf(id)
    if (!project || seen.has(project.ticket)) return []
    seen.add(project.ticket)
    return [{ ticket: project.ticket, title: project.title, why }]
  })
}

export interface TrackInput {
  id: string
  at: string
  kind: TrackKind
  ticket: string | null
  title: string
  pr: { url: string; headRef: string; state: string; reviewDecision?: string | null }
  machine: string
  session: { sessionId: string; worktree: string; started: boolean } | null
  // A related project to file it under, as one of its bugs.
  project: string | null
  projectState: 'added' | 'already' | null
}

const OUTSIDE = 'Opened by hand, outside the app'

export const trackedWork = (input: TrackInput): WorkItem => {
  const kind: WorkKind = input.kind === 'escalation' || input.kind === 'bug' ? 'alert' : 'task'
  const stage = stageOfPrState(input.pr) ?? 'review'
  const base = emptyWork(input.id, kind, input.machine, input.at)
  const session = input.session ? { sessionId: input.session.sessionId, worktree: input.session.worktree, branch: input.pr.headRef, started: input.session.started } : {}
  const own = { ...base, ...session, title: input.title, ticket: input.ticket, stage: workStageOf(kind, stage), links: [{ url: input.pr.url, kind: 'pr' as const, addedAt: input.at, sentAt: null }] }
  if (kind === 'task') {
    const report = { status: 'done' as const, summary: OUTSIDE, waitingFor: '', tested: '', logs: '', prUrl: input.pr.url, ticket: input.ticket }
    return { ...own, task: { plan: [], found: {}, questions: [], approvedAt: input.at, reached: {}, report } }
  }
  const ticket = input.ticket ?? ''
  return { ...own, fix: { pr: input.pr.url, verdict: 'partial', summary: OUTSIDE, ticket }, fixTicket: { ticket, project: input.projectState ?? 'already', assigned: false }, project: input.project, alone: input.project === null }
}

// A tracked fix is its own project: its PR names its ticket, so its merge is a bug fix to watch on demo.
export const fixReasonOf = (project: string, pr: { tickets: readonly string[] }, fixes: readonly string[]): { what: 'Bug fix'; bugTickets: string[] } | null =>
  fixes.includes(project) && pr.tickets.includes(project) ? { what: 'Bug fix', bugTickets: [project] } : null
