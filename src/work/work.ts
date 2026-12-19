import type { BuildGoal } from './buildGoal'
import type { SliceMark } from './buildProgress'
import type { DecisionSet } from './decisions'
import type { TaskState } from './task'
import type { OpenedSession } from './sessions'
import type { FilePrints, PlanReviewState } from './planReview'
import type { PlanThread } from './planThreads'
import { parseJobResult } from '../hub/jobs'

export type WorkKind = 'ticket' | 'idea' | 'alert' | 'task'
export type LinkKind = 'linear' | 'slack' | 'sentry' | 'canvas' | 'pr' | 'other'

export interface WorkLink {
  url: string
  kind: LinkKind
  addedAt: string
  sentAt: string | null
}

export interface WorkFile {
  name: string
  size: number
  type: string
  addedAt: string
  sentAt: string | null
}

export interface QueuedMessage {
  text: string
  at: string
  to: 'work' | 'lead'
}

export interface WorkMessage {
  role: 'me' | 'claude'
  text: string
  at: string
  step?: StepName
  failed?: boolean
  side?: boolean
}

export type StepName = 'design' | 'understand' | 'ask' | 'specify' | 'clarify' | 'answer' | 'plan' | 'split' | 'launch' | 'idea-ticket' | 'idea-decide' | 'create-ticket' | 'resolve-reply' | 'investigate' | 'fix' | 'reply' | 'check' | 'close' | 'task-plan' | 'task-run'

export interface StepState {
  name: StepName
  status: 'running' | 'done' | 'error'
  startedAt: string
  finishedAt: string | null
  error: string | null
}

export interface DesignBoard {
  name: string
  title: string
  summary: string
  file: string | null
}

export interface FlowPart {
  title: string
  text: string
  board: string | null
}

export interface EdgeCase {
  when: string
  then: string
  source: string
}

export interface Understand {
  summary: string
  parts: FlowPart[]
  edgeCases: EdgeCase[]
  unclear: string[]
}

export interface ChoiceOption {
  key: string
  label: string
  detail: string
}

export interface Question {
  id: string
  question: string
  why: string
  options: ChoiceOption[]
  recommended: string | null
  evidence: string
  board: string | null
  risky?: boolean
}

export interface Answer {
  id: string
  choice: string | null
  own: string | null
  at: string
  sentAt: string | null
}

export interface Audit {
  name: string
  status: 'pass' | 'needs-you'
  note: string
  from?: 'split'
  answer?: string
}

export interface Slice {
  id: string
  title: string
  lane: string
  dependsOn: string[]
  tasks: number
  summary: string
}

export type LaunchMode = 'herdr' | 'subagents' | 'stacked'

export const LAUNCH_MODES: readonly LaunchMode[] = ['herdr', 'subagents', 'stacked']

export const launchModeOf = (raw: unknown): LaunchMode => LAUNCH_MODES.find((mode) => mode === raw) ?? 'herdr'

// How many slices build at once: a number, or 'fit' for as many as the machines have room for.
export type AtOnce = number | 'fit'
export const AT_ONCE_CHOICES: readonly AtOnce[] = [2, 3, 5, 'fit']
const MAX_AT_ONCE = 8

export const atOnceOf = (raw: unknown, fallback: AtOnce = 'fit'): AtOnce => {
  if (raw === 'fit') return 'fit'
  const count = Number(raw)
  return Number.isInteger(count) && count >= 1 && count <= MAX_AT_ONCE ? count : fallback
}

export const atOnceWords = (atOnce: AtOnce): string => (atOnce === 'fit' ? 'as many as fit' : `${atOnce} at once`)

export interface LaunchState {
  mode: LaunchMode
  parallel: AtOnce
  started: string[]
  at: string
  goal?: BuildGoal
  spread?: boolean
  reviewReached?: true
  // How often the app started a slice by itself since you last did.
  autoStarts?: Record<string, number>
  // No machine had room the last time a ready slice was looked at.
  noRoom?: boolean
}

export interface IdeaDoc {
  title: string
  problem: string
  keep: string[]
  change: string[]
  open: string[]
}

export interface TicketDraft {
  title: string
  description: string
}

export interface AlertFindings {
  summary: string
  confidence: 'sure' | 'likely' | 'unsure'
  timeline: { at: string; text: string }[]
  cause: string
  checked: string
  next: 'fix' | 'ticket' | 'idea' | 'nothing'
  // Where the fix belongs, only when Claude said it.
  area?: 'backend' | 'frontend'
  reply: string
  slug: string
  why?: string
  actions?: { who: string; text: string }[]
  evidence?: { fact: string; source: EvidenceSource }[]
  notChecked?: string
}

export const EVIDENCE_SOURCES = ['db', 'logs', 'code', 'sentry', 'slack', 'linear', 'bot', 'other'] as const
export type EvidenceSource = (typeof EVIDENCE_SOURCES)[number]

export interface FixResult {
  pr: string | null
  verdict: 'verified' | 'partial' | 'failed'
  summary: string
  ticket?: string | null
}

export interface CheckResult {
  status: 'agree' | 'differs' | 'error'
  differences: { where: string; spec: string; design: string; suggestion: string }[]
  at: string
}

export interface WorkItem {
  id: string
  kind: WorkKind
  title: string
  ticket: string | null
  links: WorkLink[]
  notes: string
  notesAt: string | null
  notesSentAt: string | null
  files: WorkFile[]
  machine: string
  createdAt: string
  updatedAt: string
  stage: string
  sessionId: string | null
  started: boolean
  teamSessionId: string | null
  teamStarted: boolean
  worktree: string | null
  branch: string | null
  messages: WorkMessage[]
  step: StepState | null
  design: DesignBoard[]
  designReadAt: string | null
  // You updated the spec to the design, or kept it as it was, after this read.
  specSyncedAt?: string | null
  understand: Understand | null
  specDir: string | null
  questions: Question[]
  answers: Answer[]
  audits: Audit[]
  // What Claude suggested in the plan for the check of the whole feature on demo.
  demoCheckAdvice?: { on: boolean; why: string } | null
  slices: Slice[]
  buildMarks?: Record<string, SliceMark>
  queued?: QueuedMessage[]
  freshLead?: boolean
  // Moved off a machine that stopped answering: what was not pushed has to be done again.
  redo?: boolean
  previousSessions?: string[]
  launch: LaunchState | null
  planReview?: PlanReviewState | null
  planPrints?: FilePrints | null
  planThreads?: PlanThread[] | null
  sessions?: OpenedSession[]
  idea: IdeaDoc | null
  ideaDoc: string | null
  planDecisions: DecisionSet
  ideaDecisions: DecisionSet
  ticketDraft: TicketDraft | null
  alert: AlertFindings | null
  fix: FixResult | null
  check: CheckResult | null
  replySentAt: string | null
  archived: boolean
  closed?: { at: string; x: string; canceled: string[]; note: string } | null
  task: TaskState | null
  fixTicket?: { ticket: string; project: 'added' | 'already'; assigned: boolean } | null
  closeTicks?: string[]
  resolvedAt?: string | null
  guided?: boolean
  project?: string | null
  alone?: boolean
}

export const FEATURE_STAGES = ['build', 'review', 'ship', 'verify'] as const

export const canOpenStage = (item: Pick<WorkItem, 'kind' | 'slices'>, stage: string): boolean => item.kind === 'ticket' && item.slices.length > 0 && (FEATURE_STAGES as readonly string[]).includes(stage)

export const STAGES: Record<WorkKind, { id: string; label: string; detail: string }[]> = {
  ticket: [
    { id: 'understand', label: 'Understand', detail: 'ticket, design, threads' },
    { id: 'specify', label: 'Specify', detail: 'spec.md' },
    { id: 'clarify', label: 'Clarify', detail: 'your answers' },
    { id: 'plan', label: 'Plan', detail: 'plan.md, audits' },
    { id: 'split', label: 'Split', detail: 'tasks, slices' },
    { id: 'build', label: 'Build', detail: 'agents' },
    { id: 'review', label: 'Review', detail: 'the stack, your review' },
    { id: 'ship', label: 'Ship', detail: 'restack, merge order' },
    { id: 'verify', label: 'Verify', detail: 'dev test, production, bugs' },
  ],
  idea: [
    { id: 'explore', label: 'Explore', detail: 'talk it through' },
    { id: 'decide', label: 'Decide', detail: 'the idea so far' },
    { id: 'ticket', label: 'Ticket', detail: 'draft, then Linear' },
  ],
  alert: [
    { id: 'investigate', label: 'Investigate', detail: 'what happened' },
    { id: 'assess', label: 'Assess', detail: 'cause, next step' },
    { id: 'fix', label: 'Fix', detail: 'fix + draft PR' },
    { id: 'test', label: 'Test', detail: 'reproduce, verify' },
    { id: 'close', label: 'Close', detail: 'done checklist' },
  ],
  task: [
    { id: 'plan', label: 'Plan', detail: 'Claude reads, you approve' },
    { id: 'work', label: 'Work', detail: 'the steps, asks before writes' },
    { id: 'review', label: 'Your review', detail: 'report, PR for you' },
  ],
}

export const FIRST_STAGE: Record<WorkKind, string> = { ticket: 'understand', idea: 'explore', alert: 'investigate', task: 'plan' }

export const WORK_ID = /^w-[a-z0-9]{6,20}$/
export const TICKET = /^[A-Z][A-Z0-9]*-\d+$/

const LINEAR_URL = /^https:\/\/linear\.app\/[^/]+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/

export const linkKind = (url: string): LinkKind => {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return 'other'
  }
  const host = parsed.hostname.toLowerCase()
  if (host === 'linear.app') return 'linear'
  if (host.endsWith('.slack.com') || host === 'slack.com') return 'slack'
  if (host === 'sentry.io' || host.endsWith('.sentry.io')) return 'sentry'
  if ((host === 'claude.ai' || host.endsWith('.claude.ai')) && /^\/(artifact|design)\//.test(parsed.pathname)) return 'canvas'
  if (host === 'github.com' && /^\/[^/]+\/[^/]+\/pull\/\d+/.test(parsed.pathname)) return 'pr'
  return 'other'
}

export const cleanLink = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed.length > 2000) return null
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null
  } catch {
    return null
  }
}

export const startLinks = (added: readonly string[], typed: string, notes: string): string[] => {
  const found = [...typed.split(/\s+/), ...(notes.match(/https?:\/\/[^\s<>()]+/g) ?? [])].map(cleanLink).filter((url): url is string => url !== null)
  return [...new Set([...added, ...found])]
}

export const IDEA_OPENING = 'Here is my idea (in the notes above). Help me think it through: what do you see in the code, what should stay, what would you change, what is still open?'

export const firstStep = (kind: WorkKind, { canvas, team, now }: { canvas: boolean; team: boolean; now: boolean }): { step: StepName } & Record<string, unknown> => {
  const usual: { step: StepName } & Record<string, unknown> =
    kind === 'idea' ? { step: 'ask', text: IDEA_OPENING } : kind === 'task' ? { step: 'task-plan', thenRun: now } : kind === 'alert' ? { step: 'investigate' } : { step: 'understand' }
  if (kind === 'alert' || !canvas || !team) return usual
  return kind === 'ticket' ? { step: 'design', thenUnderstand: true } : { step: 'design', then: usual }
}

const CLAUDE_LINK = /https:\/\/(?:[a-z0-9-]+\.)?claude\.ai\/[^\s<>()[\]"']+/gi

export const canvasLinksIn = (text: string): string[] => [
  ...new Set(
    [...text.matchAll(CLAUDE_LINK)]
      .map((match) => cleanLink(match[0].replace(/[.,;:!?]+$/, '')))
      .filter((url): url is string => url !== null && linkKind(url) === 'canvas'),
  ),
]

export const ticketOfLinks = (links: readonly { url: string }[]): string | null => {
  for (const link of links) {
    const match = LINEAR_URL.exec(link.url)
    if (match) return match[1].toUpperCase()
  }
  return null
}

export const ticketOfText = (text: string): string | null => {
  const match = /\b([A-Z][A-Z0-9]{1,9}-\d{1,6})\b/.exec(text)
  return match ? match[1] : null
}

export const SAFE_FILE = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,119}$/

export const safeFileName = (raw: string): string | null => {
  const base = raw.split(/[\\/]/).pop() ?? ''
  const cleaned = base.replace(/[^A-Za-z0-9._ -]/g, '_').replace(/^[._ -]+/, '').slice(0, 120)
  return SAFE_FILE.test(cleaned) && !cleaned.includes('..') ? cleaned : null
}

export interface MachineChoice {
  id: string
  name: string
  host: string
  account?: 'team'
}

export type MachinePick = { machine: MachineChoice; warning: string | null }

export const pickMachine = (kind: WorkKind | 'design' | 'check', machines: readonly MachineChoice[], projectMachine: MachineChoice, investigationMachine: MachineChoice | null = null): MachinePick => {
  const team = machines.find((machine) => machine.account === 'team') ?? null
  if (kind === 'ticket' || kind === 'idea' || kind === 'task') return { machine: projectMachine, warning: null }
  if (kind === 'alert' && investigationMachine) return { machine: investigationMachine, warning: null }
  if (team) return { machine: team, warning: null }
  const what = kind === 'alert' ? 'Alerts are investigated' : 'Team designs are read'
  return { machine: projectMachine, warning: `${what} on the team-account machine, and none is set up. Add one in Settings → Machines and tick "team account". Using ${projectMachine.name} (personal account) for now.` }
}

export const emptyWork = (id: string, kind: WorkKind, machine: string, at: string): WorkItem => ({
  id,
  kind,
  title: '',
  ticket: null,
  links: [],
  notes: '',
  notesAt: null,
  notesSentAt: null,
  files: [],
  machine,
  createdAt: at,
  updatedAt: at,
  stage: FIRST_STAGE[kind],
  sessionId: null,
  started: false,
  teamSessionId: null,
  teamStarted: false,
  worktree: null,
  branch: null,
  messages: [],
  step: null,
  design: [],
  designReadAt: null,
  understand: null,
  specDir: null,
  questions: [],
  answers: [],
  audits: [],
  slices: [],
  launch: null,
  idea: null,
  ideaDoc: null,
  planDecisions: { questions: [], answers: [] },
  ideaDecisions: { questions: [], answers: [] },
  ticketDraft: null,
  alert: null,
  fix: null,
  check: null,
  replySentAt: null,
  archived: false,
  task: null,
})

const record = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {})
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((entry) => typeof entry === 'object' && entry !== null && !Array.isArray(entry)) as Record<string, unknown>[] : [])
const str = (value: unknown, max = 4000): string => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const strOrNull = (value: unknown, max = 200): string | null => {
  const text = str(value, max)
  return text ? text : null
}
const strings = (value: unknown, max = 600): string[] => (Array.isArray(value) ? value.map((entry) => str(entry, max)).filter(Boolean).slice(0, 50) : [])

export const shapeWork = (raw: unknown): WorkItem | null => {
  const item = record(raw)
  if (typeof item.id !== 'string' || !WORK_ID.test(item.id)) return null
  const kind = item.kind === 'ticket' || item.kind === 'idea' || item.kind === 'alert' || item.kind === 'task' ? item.kind : null
  if (!kind) return null
  const base = emptyWork(item.id, kind, typeof item.machine === 'string' ? item.machine : 'dev-vm', typeof item.createdAt === 'string' ? item.createdAt : new Date(0).toISOString())
  return { ...base, ...(item as Partial<WorkItem>), id: item.id, kind }
}

export const answerText = (answer: string): string => {
  const end = answer.lastIndexOf('}')
  if (end < 0 || answer.slice(end + 1).replace(/```/g, '').trim() !== '') return answer.trim()
  for (let start = answer.lastIndexOf('{', end); start >= 0; start = answer.lastIndexOf('{', start - 1)) {
    try {
      JSON.parse(answer.slice(start, end + 1))
      const before = answer.slice(0, start).replace(/```(json)?\s*$/i, '').trim()
      return before
    } catch {
      if (start === 0) break
    }
  }
  return answer.trim()
}

export const parseDesign = (answer: string): DesignBoard[] | null => {
  const boards = list(parseJobResult(answer)?.boards)
    .map((board) => ({ name: str(board.name, 80), title: str(board.title, 200), summary: str(board.summary, 2000), file: strOrNull(board.file, 300) }))
    .filter((board) => board.name)
  return boards.length > 0 ? boards.slice(0, 40) : null
}

export const parseUnderstand = (answer: string): Understand | null => {
  const result = record(parseJobResult(answer)?.understand)
  const summary = str(result.summary, 600)
  if (!summary) return null
  return {
    summary,
    parts: list(result.parts)
      .map((part) => ({ title: str(part.title, 200), text: str(part.text, 3000), board: strOrNull(part.board, 80) }))
      .filter((part) => part.title && part.text)
      .slice(0, 20),
    edgeCases: list(result.edgeCases)
      .map((edge) => ({ when: str(edge.when, 400), then: str(edge.then, 600), source: str(edge.source, 200) }))
      .filter((edge) => edge.when && edge.then)
      .slice(0, 40),
    unclear: strings(result.unclear),
  }
}

export const parseQuestions = (answer: string, key: 'questions' | 'decisions' = 'questions'): Question[] | null => {
  const parsed = parseJobResult(answer)
  if (!parsed || !Array.isArray(parsed[key])) return null
  return list(parsed[key])
    .map((question, index) => {
      const options = list(question.options)
        .map((option, position) => ({ key: str(option.key, 4) || String(position + 1), label: str(option.label, 300), detail: str(option.detail, 1000) }))
        .filter((option) => option.label)
        .slice(0, 3)
      return {
        id: str(question.id, 40) || `q${index + 1}`,
        question: str(question.question, 1000),
        why: str(question.why, 1000),
        options,
        recommended: strOrNull(question.recommended, 4),
        evidence: str(question.evidence, 2000),
        board: strOrNull(question.board, 80),
        risky: question.risky === true,
      }
    })
    .filter((question) => question.question)
    .slice(0, 10)
}

export const parseSpecDir = (answer: string): string | null => {
  const dir = str(parseJobResult(answer)?.specDir, 300)
  return /^[A-Za-z0-9._/-]+$/.test(dir) && !dir.includes('..') ? dir : null
}

export const parseAudits = (answer: string): Audit[] =>
  list(parseJobResult(answer)?.audits)
    .map((audit) => ({ name: str(audit.name, 120), status: audit.status === 'pass' ? ('pass' as const) : ('needs-you' as const), note: str(audit.note, 1500) }))
    .filter((audit) => audit.name)
    .slice(0, 12)

export const parseSlices = (answer: string): Slice[] | null => {
  const slices = list(parseJobResult(answer)?.slices)
    .map((slice) => ({
      id: str(slice.id, 20),
      title: str(slice.title, 200),
      lane: str(slice.lane, 40) || 'main',
      dependsOn: strings(slice.dependsOn, 20),
      tasks: typeof slice.tasks === 'number' && Number.isFinite(slice.tasks) ? Math.max(0, Math.round(slice.tasks)) : 0,
      summary: str(slice.summary, 1500),
    }))
    .filter((slice) => /^[A-Za-z0-9._-]{1,20}$/.test(slice.id) && slice.title)
  return slices.length > 0 ? slices.slice(0, 40) : null
}

export const readySlices = (slices: readonly Slice[], started: readonly string[]): Slice[] =>
  slices.filter((slice) => !started.includes(slice.id) && slice.dependsOn.every((dependency) => started.includes(dependency) || !slices.some((other) => other.id === dependency)))

export const startedIn = (answer: string): string[] | null => {
  const found = [...answer.matchAll(/"started"\s*:\s*\[([^\]]*)\]/g)]
  if (found.length === 0) return null
  return [...new Set(found.flatMap((match) => [...match[1].matchAll(/"([A-Za-z0-9._-]{1,20})"/g)].map((id) => id[1])))]
}

export const stackOrder = (slices: readonly Slice[], started: readonly string[]): Slice[] => {
  const order: Slice[] = []
  const placed = [...started]
  for (;;) {
    const next = readySlices(slices, placed)[0]
    if (!next) break
    order.push(next)
    placed.push(next.id)
  }
  return [...order, ...slices.filter((slice) => !placed.includes(slice.id))]
}

export const parseIdea = (answer: string): IdeaDoc | null => {
  const idea = record(parseJobResult(answer)?.idea)
  const title = str(idea.title, 200)
  if (!title) return null
  return { title, problem: str(idea.problem, 3000), keep: strings(idea.keep), change: strings(idea.change), open: strings(idea.open) }
}

export const parseTicketDraft = (answer: string): TicketDraft | null => {
  const draft = record(parseJobResult(answer)?.ticket)
  const title = str(draft.title, 200)
  const description = str(draft.description, 20_000)
  return title && description ? { title, description } : null
}

export const parseCreatedTicket = (answer: string): string | null => {
  const id = str(parseJobResult(answer)?.created, 20).toUpperCase()
  return TICKET.test(id) ? id : null
}

export const parseAlert = (answer: string): AlertFindings | null => {
  const alert = record(parseJobResult(answer)?.alert)
  const summary = str(alert.summary, 1500)
  if (!summary) return null
  const confidence = alert.confidence === 'sure' || alert.confidence === 'likely' ? alert.confidence : 'unsure'
  const next = alert.next === 'fix' || alert.next === 'ticket' || alert.next === 'idea' ? alert.next : 'nothing'
  const slug = str(alert.slug, 60).toLowerCase()
  return {
    summary,
    confidence,
    timeline: list(alert.timeline)
      .map((entry) => ({ at: str(entry.at, 40), text: str(entry.text, 600) }))
      .filter((entry) => entry.text)
      .slice(0, 30),
    cause: str(alert.cause, 3000),
    checked: str(alert.checked, 2000),
    next,
    ...(alert.area === 'backend' || alert.area === 'frontend' ? { area: alert.area } : {}),
    reply: str(alert.reply, 2000),
    slug: /^[a-z0-9][a-z0-9-]{1,59}$/.test(slug) ? slug : 'alert',
    why: str(alert.why, 3000),
    actions: list(alert.actions)
      .map((entry) => ({ who: str(entry.who, 60), text: str(entry.text, 800) }))
      .filter((entry) => entry.text)
      .slice(0, 12),
    evidence: list(alert.evidence)
      .map((entry) => ({ fact: str(entry.fact, 600), source: (EVIDENCE_SOURCES as readonly string[]).includes(String(entry.source)) ? (entry.source as EvidenceSource) : ('other' as const) }))
      .filter((entry) => entry.fact)
      .slice(0, 40),
    notChecked: str(alert.notChecked, 1500),
  }
}

export const parseFix = (answer: string): FixResult | null => {
  const fix = record(parseJobResult(answer)?.fix)
  const verdict = fix.verdict === 'verified' || fix.verdict === 'partial' || fix.verdict === 'failed' ? fix.verdict : null
  if (!verdict) return null
  const pr = str(fix.pr, 300)
  const ticket = str(fix.ticket, 40).toUpperCase()
  return { pr: /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/.test(pr) ? pr : null, verdict, summary: str(fix.summary, 3000), ticket: TICKET.test(ticket) ? ticket : null }
}

export const parseCheck = (answer: string, at: string): CheckResult => {
  const check = record(parseJobResult(answer)?.check)
  const status = check.status === 'agree' || check.status === 'differs' ? check.status : 'error'
  return {
    status,
    differences: list(check.differences)
      .map((difference) => ({ where: str(difference.where, 200), spec: str(difference.spec, 1000), design: str(difference.design, 1000), suggestion: str(difference.suggestion, 1000) }))
      .filter((difference) => difference.where)
      .slice(0, 30),
    at,
  }
}

const TITLE_LINE = /^\[title\][ \t]*(.*)$/m

export const titleFromAnswer = (answer: string): string | null => {
  const name = TITLE_LINE.exec(answer)?.[1]?.trim()
  return name ? name.slice(0, 80) : null
}

export const withoutTitleLine = (answer: string): string => answer.replace(/^\[title\][^\n]*\n?/gm, '').trim()

export const titleOf = (item: Pick<WorkItem, 'title' | 'ticket' | 'kind' | 'notes' | 'links'>): string => {
  if (item.title) return item.title
  if (item.ticket) return item.ticket
  const firstLine = item.notes.split('\n').find((line) => line.trim())?.trim()
  if (firstLine) return firstLine.slice(0, 80)
  return item.kind === 'alert' ? 'An alert' : item.kind === 'idea' ? 'A new idea' : item.kind === 'task' ? 'A task' : 'A new ticket'
}

export const branchFor = (item: Pick<WorkItem, 'id' | 'kind' | 'ticket'>): string =>
  item.kind === 'ticket' && item.ticket ? `matan/${item.ticket.toLowerCase()}-work` : `matan/${item.kind}-${item.id.slice(2)}`

export const unsentContext = (item: Pick<WorkItem, 'notes' | 'notesAt' | 'notesSentAt' | 'links' | 'files'>, filesDir: string): string => {
  const parts: string[] = []
  const newLinks = item.links.filter((link) => link.sentAt === null)
  if (newLinks.length > 0) parts.push(`Links Matan added:\n${newLinks.map((link) => `- ${link.url} (${link.kind})`).join('\n')}`)
  if (item.notes.trim() && item.notesAt !== null && item.notesAt !== item.notesSentAt) parts.push(`Matan's notes (the whole text, as it is now):\n${item.notes.trim()}`)
  const newFiles = item.files.filter((file) => file.sentAt === null)
  if (newFiles.length > 0) parts.push(`Files Matan added, saved on this machine in ${filesDir}:\n${newFiles.map((file) => `- ${file.name} (${file.type || 'file'})`).join('\n')}`)
  return parts.length > 0 ? `New context from Matan:\n\n${parts.join('\n\n')}` : ''
}

export const markContextSent = <T extends Pick<WorkItem, 'notesAt' | 'notesSentAt' | 'links' | 'files'>>(item: T, at: string): T => ({
  ...item,
  notesSentAt: item.notesAt,
  links: item.links.map((link) => (link.sentAt === null ? { ...link, sentAt: at } : link)),
  files: item.files.map((file) => (file.sentAt === null ? { ...file, sentAt: at } : file)),
})

export const answersText = (questions: readonly Question[], answers: readonly Answer[]): string =>
  answers
    .filter((answer) => answer.sentAt === null)
    .map((answer) => {
      const question = questions.find((candidate) => candidate.id === answer.id)
      const chosen = question?.options.find((option) => option.key === answer.choice)
      const reply = answer.own ? `Matan's own answer, word for word: ${answer.own}` : chosen ? `Option ${chosen.key}: ${chosen.label}` : 'No answer'
      return `- ${answer.id}: ${question?.question ?? '(question)'}\n  ${reply}`
    })
    .join('\n')

export const workSummary = (item: WorkItem): string => {
  const step = item.step?.status === 'running' ? `${item.step.name} running` : STAGES[item.kind].find((stage) => stage.id === item.stage)?.label ?? item.stage
  return `${item.kind} · ${step}`
}

export interface AlertEntry {
  channel: string
  link: string
  at: string
  title: string
  source: 'sentry' | 'aquaman' | 'person' | 'other'
  handled: boolean
}

export const ALERT_CHANNELS = ['#production', '#rnd-escalations']

export const parseAlerts = (answer: string): AlertEntry[] | null => {
  const parsed = parseJobResult(answer)
  if (!parsed || !Array.isArray(parsed.alerts)) return null
  return list(parsed.alerts)
    .map((alert) => {
      const source: AlertEntry['source'] = alert.source === 'sentry' || alert.source === 'aquaman' || alert.source === 'person' ? alert.source : 'other'
      return { channel: str(alert.channel, 80), link: cleanLink(alert.link) ?? '', at: str(alert.at, 40), title: str(alert.title, 300), source, handled: alert.handled === true }
    })
    .filter((alert, index) => alert.title && linkKind(alert.link) === 'slack' && !CLOSED_MARKS.has(String(list(parsed.alerts)[index].mark)))
    .sort((left, right) => right.at.localeCompare(left.at))
    .slice(0, 60)
}

const CLOSED_MARKS = new Set(['done', 'declined'])

export type AlertMark = 'done' | 'declined' | 'none'

export const ALERT_WINDOW_HOURS = 24
const ALERT_WINDOW_MS = ALERT_WINDOW_HOURS * 60 * 60 * 1000
const ALERT_KEEP_MS = 7 * 24 * 60 * 60 * 1000

export const parseAlertChecks = (answer: string): { link: string; mark: AlertMark }[] => {
  const parsed = parseJobResult(answer)
  if (!parsed || !Array.isArray(parsed.checked)) return []
  return list(parsed.checked).map((entry) => ({ link: str(entry.link, 400), mark: entry.mark === 'done' || entry.mark === 'declined' ? entry.mark : 'none' }))
}

export const olderAlerts = <T extends Pick<AlertEntry, 'at'>>(alerts: readonly T[], now: number): T[] => alerts.filter((alert) => now - Date.parse(alert.at) >= ALERT_WINDOW_MS)

export const mergeAlerts = (previous: readonly AlertEntry[], fresh: readonly AlertEntry[], checked: readonly { link: string; mark: AlertMark }[], now: number): AlertEntry[] => {
  const closed = new Set(checked.filter((check) => check.mark !== 'none').map((check) => check.link))
  const freshLinks = new Set(fresh.map((alert) => alert.link))
  const kept = olderAlerts(previous, now).filter((alert) => !freshLinks.has(alert.link) && !closed.has(alert.link) && now - Date.parse(alert.at) < ALERT_KEEP_MS)
  return [...fresh, ...kept].sort((left, right) => right.at.localeCompare(left.at))
}

const CHANNEL_ORDER = ['#rnd-escalations', '#production']
const channelRank = (channel: string) => {
  const rank = CHANNEL_ORDER.indexOf(channel)
  return rank < 0 ? CHANNEL_ORDER.length : rank
}

export const orderAlerts = <T extends Pick<AlertEntry, 'channel' | 'at'>>(alerts: readonly T[]): T[] =>
  [...alerts].sort((left, right) => channelRank(left.channel) - channelRank(right.channel) || right.at.localeCompare(left.at))

export const visibleAlerts = (alerts: readonly AlertEntry[], removed: readonly string[]): AlertEntry[] => {
  const hidden = new Set(removed)
  return alerts.filter((alert) => !hidden.has(alert.link))
}

export const STEP_LABEL: Record<StepName, string> = {
  design: 'Read the design canvas',
  understand: 'Read the ticket, the design and the threads',
  ask: 'Message',
  specify: 'Write the spec and find the questions',
  clarify: 'Find the questions',
  'resolve-reply': 'Draft the reply that it is fixed',
  'idea-decide': 'My decisions on the idea',
  answer: 'Write your answers into the spec',
  plan: 'Write the plan, with its audits',
  split: 'Write the tasks and split them into slices',
  launch: 'Start the slices',
  'idea-ticket': 'Draft the Linear ticket',
  'create-ticket': 'Create the ticket in Linear',
  investigate: 'Investigate and assess',
  fix: 'Fix, test, open a draft PR',
  reply: 'Send the reply in the thread',
  check: 'Compare spec, design and Slack',
  close: 'Close the investigation',
  'task-plan': 'Read the links and plan',
  'task-run': 'Do the task',
}

const LINEAR_ISSUE = /linear\.app\/[^/]+\/issue\/([A-Z][A-Z0-9]+-\d+)/

export const ticketsOfWork = (item: Pick<WorkItem, 'ticket' | 'links'>): string[] => {
  const found = [item.ticket, ...item.links.filter((link) => link.kind === 'linear').map((link) => LINEAR_ISSUE.exec(link.url)?.[1] ?? null)]
  return [...new Set(found.filter((ticket): ticket is string => ticket !== null))]
}

const NEXT_WORDS: Record<string, string> = { fix: 'fix it', ticket: 'make a ticket', idea: 'needs a real change', nothing: 'not a bug' }

export const investigationState = (item: Pick<WorkItem, 'archived' | 'alert' | 'fix' | 'step'> & { running: boolean }): { label: string; tone: 'machine' | 'you' | 'settled' | 'idle' } => {
  if (item.archived) return { label: 'Closed', tone: 'idle' }
  if (item.running) return { label: item.step?.name === 'fix' ? 'Fixing' : 'Investigating', tone: 'machine' }
  if (item.fix) return { label: `Fixed · ${item.fix.verdict}`, tone: 'settled' }
  if (item.alert) return { label: `Assessed · ${NEXT_WORDS[item.alert.next] ?? item.alert.next}`, tone: 'you' }
  return { label: 'Not investigated', tone: 'idle' }
}

const TICKET_IN_TEXT = /\b([A-Z][A-Z0-9]+-\d+)\b/

export const fixTicketOf = (item: Pick<WorkItem, 'ticket' | 'title' | 'links' | 'fix'>): string | null =>
  item.fix?.ticket ?? item.ticket ?? TICKET_IN_TEXT.exec(item.title)?.[1] ?? ticketsOfWork(item)[0] ?? null

const slackThreadOf = (url: string): string | null => {
  const found = /^https:\/\/[^/]*slack\.com\/archives\/([A-Z0-9]+)\/p(\d+)(?:\?(.*))?$/i.exec(url)
  if (!found) return null
  const root = new URLSearchParams(found[3] ?? '').get('thread_ts')
  return `${found[1].toUpperCase()}/${root ? root.replace('.', '') : found[2]}`
}

const isSameLink = (one: string, other: string): boolean => one === other || (slackThreadOf(one) !== null && slackThreadOf(one) === slackThreadOf(other))

export const alertToReuse = <T extends { kind: string; archived: boolean; links: readonly { url: string }[] }>(items: readonly T[], link: string): T | null =>
  items.find((item) => item.kind === 'alert' && !item.archived && item.links.some((entry) => isSameLink(entry.url, link))) ?? null

const PLANNING_STEPS: ReadonlySet<StepName> = new Set(['understand', 'specify', 'plan', 'split'])

const triedSince = (item: Pick<WorkItem, 'links' | 'designReadAt' | 'messages'>): boolean => {
  const newest = item.links.filter((link) => unreadDesign(item).includes(link.url)).reduce((latest, link) => (link.addedAt > latest ? link.addedAt : latest), '')
  const tried = item.messages.findLast((message) => message.role === 'claude' && message.step === 'design')?.at
  return tried !== undefined && tried >= newest
}

export const readsLinkFirst = (item: Pick<WorkItem, 'kind' | 'links' | 'designReadAt' | 'messages'> & { launch?: WorkItem['launch'] }, step: StepName, hasTeam: boolean): boolean => {
  if (!hasTeam || step === 'design') return false
  if (item.kind === 'ticket') return PLANNING_STEPS.has(step) && !item.launch && unreadDesign(item).length > 0 && !triedSince(item)
  return (item.kind === 'idea' || item.kind === 'task') && item.designReadAt === null && item.links.some((link) => link.kind === 'canvas')
}

// What runs after a design read. A read that ends without boards still goes on, but never asks for the read again.
export const afterDesignRead = (item: Pick<WorkItem, 'kind' | 'understand' | 'launch'>, payload: { thenUnderstand?: unknown; then?: unknown }, read: boolean): Record<string, unknown> | null => {
  const then = payload.thenUnderstand === true ? { step: 'understand' } : typeof payload.then === 'object' && payload.then !== null ? (payload.then as Record<string, unknown>) : null
  if (read && item.kind === 'ticket' && item.understand !== null && !item.launch && then?.step !== 'ask') return { step: 'understand', designTried: true, ...(then?.guided === true ? { guided: true } : {}) }
  return then && { ...then, designTried: true }
}

const wroteBefore = (item: Pick<WorkItem, 'messages'>, step: StepName, at: string) => item.messages.some((message) => message.role === 'claude' && message.step === step && !message.failed && message.at < at)

// A spec written before the design was read is out of date until you update it or keep it.
export const staleAfterDesign = (item: Pick<WorkItem, 'kind' | 'launch' | 'designReadAt' | 'specDir' | 'specSyncedAt' | 'messages'>): 'spec' | 'plan' | null => {
  const read = item.designReadAt
  if (item.kind !== 'ticket' || item.launch || !read || !item.specDir || (item.specSyncedAt ?? '') >= read || !wroteBefore(item, 'specify', read)) return null
  return wroteBefore(item, 'plan', read) ? 'plan' : 'spec'
}

export const syncSpecText = (stale: 'spec' | 'plan', specDir: string): string =>
  stale === 'plan'
    ? `The design was read after you wrote the spec and the plan. Read the design boards (the design note below says where) and update the spec, the plan and the tasks in ${specDir} so they match the boards. Do not build anything. Then tell me in a few lines what changed, or that nothing had to.`
    : `The design was read after you wrote the spec. Read the design boards (the design note below says where) and update the spec in ${specDir} so it matches the boards. Do not build anything. Then tell me in a few lines what changed, or that nothing had to.`

export const unreadDesign = (item: Pick<WorkItem, 'links' | 'designReadAt'>): string[] =>
  item.links.filter((link) => link.kind === 'canvas' && (item.designReadAt === null || link.addedAt > item.designReadAt)).map((link) => link.url)

export const designReadOf = (item: Pick<WorkItem, 'id' | 'kind'>, team: string): { step: StepName } & Record<string, unknown> =>
  item.kind === 'ticket'
    ? { step: 'design', thenUnderstand: true }
    : { step: 'design', then: { step: 'ask', text: `I had the claude.ai link read for you on ${team}; its copy is saved on this machine in ~/.pr-review/work/${item.id}/design. Read it and go on with what I asked.` } }
