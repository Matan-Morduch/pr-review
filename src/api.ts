import type { PluginState, WalkthroughKind } from './review/walkthroughKind'
import type { BtwEntry, BtwTarget } from './lib/btw'
import type { ClosingView } from './work/closing'
import type { Wait } from './hub/waits'
import type { StepView } from './hub/agentSteps'
import type { AgentCounts } from './hub/agentsView'
import type { DevtestBadge } from './hub/devtest'
import type { InboxView } from './factory/inboxTypes'
import type { DeskArea, DeskItem, ProjectAreas } from './hub/desk'
import type { OpenPr } from './hub/openPrs'
import type { FixPrRow } from './work/fixProgress'
import type { TrackKind, TrackView } from './factory/trackPr'
import type { Favorite } from './hub/favorites'
import type { Improvement } from './hub/improvements'
import type { FutureIdea } from './work/futureIdeas'
import type { AlertEntry, StepName, WorkItem, WorkKind } from './work/work'
import type { Job, JobRequest } from './hub/jobs'
import type { SlackChannelsView } from './hub/slackChannels'
import type { AutomationView, ProjectSettings, ServerNotice } from './hub/automation'
import type { BuilderFinding } from './lib/builderCheck'
import type { OrchestratorView } from './hub/orchestrator'
import type { MachineLoad } from './hub/machinePick'
import type { MachineSettings } from './hub/machineSettings'
import type { BugDetail, Hub } from './hub/hub'
import type { PrRef } from './lib/prRef'
import type { Actor, TimelineItem } from './lib/timeline'
import type { OrderEntry } from './review/types'
import type { UncommittedFile } from './review/ownChanges'
import type { ViewedWire } from './lib/viewed'
import type { ImproveView } from './hub/improve'
import type { MergeDecision } from './hub/mergeDecisions'

export interface PrFile {
  path: string
  previousPath: string | null
  status: string
  additions: number
  deletions: number
  patch: string | null
}

export interface SkipFile {
  path: string
  keys: string[]
}

export interface PrData {
  ref: PrRef
  autoViewed?: Record<string, string[]>
  skipPending?: SkipFile[]
  builderChecks?: boolean
  builderFindings?: BuilderFinding[]
  pr: {
    title: string
    bodyHtml: string
    createdAt: string
    commits: number
    labels: { name: string; color: string }[]
    requestedReviewers: Actor[]
    state: string
    endedAt?: string | null
    mergedBy?: string | null
    url: string
    author: Actor
    baseRef: string
    headRef: string
    headSha: string
    additions: number
    deletions: number
    changedFiles: number
    checks?: string | null
    reviewDecision?: string | null
    mine?: boolean
  }
  files: PrFile[]
  viewed: ViewedWire
}

const request = async <T>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, init)
  const payload = await response.json().catch(() => ({ error: `Server answered ${response.status}` }))
  if (!response.ok) throw new Error(payload.error ?? `Server answered ${response.status}`)
  return payload as T
}

// `kept`: the page has nothing of this PR yet, so the server may answer with what it keeps and tell the page if that moved.
export const fetchPr = (ref: string, { kept = false } = {}) => request<PrData>(`/api/pr?ref=${encodeURIComponent(ref)}${kept ? '&kept=1' : ''}`)

export const fetchConversation = (ref: string, { kept = false } = {}) =>
  request<{ items: TimelineItem[] }>(`/api/conversation?ref=${encodeURIComponent(ref)}${kept ? '&kept=1' : ''}`)

export interface VmSession {
  id: string
  updatedAt: string
  cwd: string
  title: string
}

export interface VmWorktree {
  path: string
  branch: string
  headSha: string
  sessions: VmSession[]
}

export interface VmTargets {
  live?: string[] | null
  worktrees: VmWorktree[]
  canCreate: boolean
}

export interface RunEvent {
  seq: number
  t: 'text' | 'tool' | 'done' | 'error'
  text: string
}

export interface QueuedClaudeRun {
  kind: string
  queuedAt: string
  waitingOnKind: string | null
  skipped?: string
}

export interface ClaudeRun {
  id: string
  kind: string
  status: 'running' | 'done' | 'error'
  startedAt: string
  finishedAt: string | null
  sessionId: string
  result: string | null
  events: RunEvent[]
}

const json = (body: unknown): RequestInit => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

const withRef = (path: string, ref: string) => `/api${path}?ref=${encodeURIComponent(ref)}`

export const fetchFileSource = (ref: string, path: string, sha: string) =>
  request<{ lines: string[] }>(`${withRef('/file', ref)}&path=${encodeURIComponent(path)}&sha=${encodeURIComponent(sha)}`)

export interface VmStatus {
  state: 'ok' | 'login' | 'rebooting' | 'unreachable'
  detail: string
  checkedAt: string
}

export const fetchVmStatus = (fresh: boolean) => request<VmStatus>(`/api/vm/status${fresh ? '?fresh=1' : ''}`)

export const fetchOrderLog = () => request<{ entries: OrderEntry[] }>('/api/order-log')

export const saveOrderEntry = (entry: Partial<OrderEntry> & { id: string }) =>
  request<{ entries: OrderEntry[] }>('/api/order-log', { method: 'PUT', ...json(entry) })

export const writeFeedbackReport = (ref: string) =>
  request<{ path: string; notes: number; bytes: number }>(withRef('/feedback-report', ref), { method: 'POST', ...json({}) })

export interface SkipReviewSettings {
  imports: boolean
  builders: boolean
}

export const fetchSkipReview = () => request<SkipReviewSettings>('/api/skip-review')

export const saveSkipReview = (settings: SkipReviewSettings) => request<SkipReviewSettings>('/api/skip-review', { method: 'PUT', ...json(settings) })

export const applyBuilderSkip = (ref: string) => request<{ ok: boolean }>(withRef('/skip-review/apply', ref), { method: 'POST', ...json({}) })

export interface MergeEntry {
  key: string
  owner: string
  repo: string
  number: number
  title: string
  queuedAt: string
  state: 'queued' | 'merged' | 'stopped'
  note: string
  needsYou: boolean
  checkedAt: string | null
  lastFix?: string
  decision?: MergeDecision | null
}

export const fetchMergeQueue = () => request<{ entries: MergeEntry[] }>('/api/merge-queue')

export const retryMerge = (ref: string, hint: string) => request<{ entries: MergeEntry[] }>(withRef('/merge-queue/retry', ref), { method: 'POST', ...json({ hint }) })
export const commitMergePastHook = (ref: string, tree: string) => request<{ entries: MergeEntry[] }>(withRef('/merge-queue/commit-past-hook', ref), { method: 'POST', ...json({ tree }) })
export const queueMerge = (ref: string) => request<{ entries: MergeEntry[] }>(withRef('/merge-queue', ref), { method: 'POST', ...json({}) })

export const cancelMerge = (ref: string) => request<{ entries: MergeEntry[] }>(withRef('/merge-queue', ref), { method: 'DELETE' })

export const fetchOrderingKeys = () => request<{ keys: string[] }>('/api/runs/ordering')

export const fetchHub = (fresh: boolean) => request<Hub>(`/api/hub${fresh ? '?fresh=1' : ''}`)

export const orderHubProjects = (order: string[]) => request<{ order: string[] }>('/api/hub/projects/order', { method: 'PUT', ...json({ order }) })
export const fetchOpenPrs = () => request<{ prs: OpenPr[] }>('/api/open-prs')
interface DeskAnswer {
  items: DeskItem[]
  areas?: ProjectAreas
  inbox: InboxView
}

export const fetchDesk = () => request<DeskAnswer>('/api/desk')
export const markDeskItem = (mark: { key: string; action: 'open' | 'done' | 'ignore' | 'unignore' | 'snooze' | 'unsnooze'; sig?: string; until?: string }) => request<DeskAnswer>('/api/desk/mark', { method: 'POST', ...json(mark) })
export const tagProjectArea = (project: string, area: DeskArea | null) => request<DeskAnswer>('/api/desk/area', { method: 'POST', ...json({ project, area }) })
export const fetchRunningBuild = () => request<{ build: string | null }>('/api/version', { cache: 'no-store' })
export const fetchSecureAddress = () => request<{ url: string | null }>('/api/https-address')
export const saveLocalState = (entries: Record<string, string>) => request<{ saved: number }>('/api/local-state', { method: 'PUT', ...json({ entries }) })
export const fetchFavorites = () => request<{ items: Favorite[] }>('/api/favorites')
export const saveFavorites = (items: Favorite[]) => request<{ items: Favorite[] }>('/api/favorites', { method: 'PUT', ...json({ items }) })
export const fetchNames = () => request<{ items: Record<string, string> }>('/api/names')
export const saveNames = (items: Record<string, string>) => request<{ items: Record<string, string> }>('/api/names', { method: 'PUT', ...json({ items }) })
export const addHubProject = (ticket: string) => request<Hub>('/api/hub/projects', { method: 'POST', ...json({ ticket }) })

export const removeHubProject = (ticket: string) =>
  request<Hub>(`/api/hub/projects?ticket=${encodeURIComponent(ticket)}`, { method: 'DELETE' })

export const fetchConfig = () => request<{ linear: boolean }>('/api/config')

export interface QaSettings {
  chosen: { id: string; name: string }[]
  users: { id: string; name: string }[]
}

export interface WaitsView {
  waits: Wait[]
  checkedAt: string | null
  error: string | null
  checking: boolean
}

export const fetchClosing = (id: string) => request<ClosingView>(`/api/work/closing?id=${encodeURIComponent(id)}`)
export const resolveWork = (id: string) => request<ClosingView>(`/api/work/resolve?id=${encodeURIComponent(id)}`, { method: 'POST' })

export const fetchWaits = () => request<WaitsView>('/api/waits')
export const startWait = (body: { ticket: string; reason: string; thread: string; days: number; onTicket: boolean }) => request<WaitsView>('/api/waits', { method: 'PUT', ...json(body) })
export const stopWait = (ticket: string) => request<WaitsView>('/api/waits/stop', { method: 'POST', ...json({ ticket }) })
export const waitAgainFor = (ticket: string, days: number) => request<WaitsView>('/api/waits/again', { method: 'POST', ...json({ ticket, days }) })
export const pingSupport = (ticket: string, text: string) => request<WaitsView>('/api/waits/ping', { method: 'POST', ...json({ ticket, text }) })
export const checkWaitsNow = () => request<WaitsView>('/api/waits/check', { method: 'POST' })

export const fetchDevtestMailbox = () => request<{ user: string; saved: boolean }>('/api/devtest-mailbox')

export const saveDevtestMailbox = (change: { user?: string; appPassword?: string; clear?: boolean }) => request<{ user: string; saved: boolean }>('/api/devtest-mailbox', { method: 'PUT', ...json(change) })

export const fetchQaCreators = () => request<QaSettings>('/api/qa-creators')

export const saveQaCreators = (ids: string[]) => request<QaSettings>('/api/qa-creators', { method: 'PUT', ...json({ ids }) })

export const saveLinearKey = (linearApiKey: string) =>
  request<{ linear: boolean; name: string | null }>('/api/config', { method: 'PUT', ...json({ linearApiKey }) })

export const fetchFingerprint = (ref: string) => request<{ sha: string; fingerprint: string }>(withRef('/fingerprint', ref))

export const fetchSkill = () => request<{ text: string; typesFirst: string; reply: string }>('/api/skill')

export const fetchReview = (ref: string) => request<{ review: unknown }>(withRef('/review', ref))

export const saveReview = async (ref: string, review: unknown, revision: number): Promise<{ revision: number } | 'conflict'> => {
  const response = await fetch(`${withRef('/review', ref)}&revision=${revision}`, { method: 'PUT', ...json(review) })
  if (response.status === 409) return 'conflict'
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.error ?? `Server answered ${response.status}`)
  return payload as { revision: number }
}

export const fetchTargets = (ref: string, branch: string) =>
  request<VmTargets>(`${withRef('/vm/targets', ref)}&branch=${encodeURIComponent(branch)}`)

export const createVmWorktree = (ref: string, branch: string) =>
  request<{ path?: string; error?: string }>(withRef('/vm/worktree', ref), { method: 'POST', ...json({ branch }) })

export const startClaudeRun = (
  ref: string,
  run: { kind: string; prompt: string; path: string; sessionId: string; resume: boolean; after?: { headSha: string; typesFirst: boolean; stackedBranches: string[] }; orderMode?: 'place' | 'repair' },
) => request<{ run: ClaudeRun }>(withRef('/claude/run', ref), { method: 'POST', ...json(run) })

export const startOrQueueClaudeRun = (ref: string, run: { kind: string; prompt: string; path: string; sessionId: string; resume: boolean }) =>
  request<{ run: ClaudeRun } | { queued: true }>(withRef('/claude/run', ref), { method: 'POST', ...json({ ...run, queue: true }) })

export const cancelQueuedRun = (ref: string) => request<{ ok: true }>(withRef('/claude/unqueue', ref), { method: 'POST', ...json({}) })

export const placePrSession = (ref: string) => request<{ machine: { id: string; name: string }; fork: boolean }>(withRef('/pr/session', ref))
export const startPrSession = (ref: string, body: { machine: string; branch: string }) =>
  request<{ target: { cwd: string; worktree: string; sessionId: string; started: boolean }; run?: ClaudeRun }>(withRef('/pr/session', ref), { method: 'POST', ...json(body) })
export const forkPrFromLead = (ref: string) => request<{ target: { cwd: string; worktree: string; sessionId: string; started: boolean }; run: ClaudeRun }>(withRef('/pr/fork-lead', ref), { method: 'POST', ...json({}) })

export const fetchSessionContext = (session: string) => request<{ context: number | null; window: number }>(`/api/claude/context?session=${encodeURIComponent(session)}`)

export const placeNewLines = (ref: string) => request<{ outcome: string }>(withRef('/review/place', ref), { method: 'POST', ...json({}) })
export interface OrderEvent {
  id: string
  text: string
  undoneAt: string | null
}
export const lastOrderEvent = (ref: string) => request<{ events: OrderEvent[] }>(`/api/events?types=order.applied&limit=1&pr=${encodeURIComponent(ref.toLowerCase())}`).then(({ events }) => events[0] ?? null)
export const undoEvent = (id: string) => request<{ text: string }>('/api/events/undo', { method: 'POST', ...json({ id }) })

export const stopClaudeRun = (ref: string) =>
  request<{ ok: true }>(withRef('/claude/stop', ref), { method: 'POST', ...json({}) })

export const claudeEventsUrl = (ref: string) => withRef('/claude/events', ref)

export const saveViewed = (ref: string, viewed: ViewedWire) =>
  request<{ ok: true }>(`/api/viewed?ref=${encodeURIComponent(ref)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(viewed),
  })

export interface TranscriptEntry {
  role: 'user' | 'assistant' | 'tool' | 'note' | 'summary'
  text: string
  at: string
}

export interface Transcript {
  entries: TranscriptEntry[]
  total: number
  missing: boolean
  error?: string
}

export const fetchTranscript = (ref: string, cwd: string, sessionId: string, limit: number) =>
  request<Transcript>(
    `${withRef('/claude/transcript', ref)}&path=${encodeURIComponent(cwd)}&session=${sessionId}&limit=${limit}`,
  )

export const IMPROVE_EVENTS_URL = '/api/improve/events'

export const fetchImprove = () => request<ImproveView>('/api/improve')

export const runImprove = (text: string | null) => request<ImproveView>('/api/improve/run', { method: 'POST', ...json(text === null ? {} : { text }) })

export const stopImprove = () => request<ImproveView>('/api/improve/stop', { method: 'POST', ...json({}) })

export const markImproveNotes = (keys: string[], handled: boolean) => request<ImproveView>('/api/improve/notes', { method: 'POST', ...json({ keys, handled }) })

export const resetImprove = () => request<ImproveView>('/api/improve/reset', { method: 'POST', ...json({}) })

export interface ExplainView {
  page: { headSha: string; generatedAt: string; bytes: number } | null
  running: boolean
  failure: string | null
}

const ofKind = (path: string, ref: string, kind: WalkthroughKind) => `${withRef(path, ref)}&kind=${kind}`

export const fetchExplain = (ref: string, kind: WalkthroughKind) => request<ExplainView>(ofKind('/explain', ref, kind))

export interface EvidencePlugin {
  machine: string
  state: PluginState
}

export const fetchEvidencePlugin = (ref: string) => request<EvidencePlugin>(withRef('/explain/plugin', ref))

export const runExplain = (ref: string, kind: WalkthroughKind, run: { worktree: string; headSha: string; baseRef: string; title: string; install: boolean }) =>
  request<ExplainView>(ofKind('/explain/run', ref, kind), { method: 'POST', ...json(run) })

export const stopExplain = (ref: string, kind: WalkthroughKind) => request<ExplainView>(ofKind('/explain/stop', ref, kind), { method: 'POST', ...json({}) })

export const explainEventsUrl = (ref: string, kind: WalkthroughKind) => ofKind('/explain/events', ref, kind)

export const explainPageUrl = (ref: string, kind: WalkthroughKind, version: string) => `${ofKind('/explain/page', ref, kind)}&v=${encodeURIComponent(version)}`

export interface WorktreeState {
  busy: boolean
  reason: string | null
  head: string | null
  uncommitted?: UncommittedFile[]
}

export const fetchWorktreeState = (ref: string, worktree: string) =>
  request<WorktreeState>(`${withRef('/vm/worktree-state', ref)}&path=${encodeURIComponent(worktree)}`)

export interface TypeUse {
  file: string
  line: number
  col: number
  name: string
  kind: 'func' | 'method' | 'type' | 'field' | 'const'
  recv?: string
  defFile?: string
  defLine?: number
}

export interface TypeImpl {
  file: string
  line: number
  name: string
  recv: string
  iface: string
  ifaceFile: string
  ifaceLine: number
  kind?: 'type' | 'method'
  methods?: number
}

export interface TypeIndex {
  headSha: string
  uses: TypeUse[]
  impls?: TypeImpl[]
  errors: string[]
  tookMs: number
  indexed?: string[]
}

export const fetchTypeIndex = (ref: string, worktree: string, headSha: string, files: string[]) =>
  request<TypeIndex>('/api/typeindex', { method: 'POST', ...json({ ref, worktree, headSha, files }) })

export const closePr = (ref: string) => request<{ entries: MergeEntry[] }>(withRef('/pr/close', ref), { method: 'POST', ...json({}) })

export interface MachineInfo extends MachineSettings {
  id: string
  name: string
  host: string
  builtIn: boolean
  account?: 'team'
}

export interface MachinesView {
  machines: MachineInfo[]
  defaultMachine: string
  projects: Record<string, string>
  prMachine: string | null
  prBuiltOn?: { machine: string; session: string; slice: string | null } | null
  investigations?: string | null
}

export interface MachineStatus extends VmStatus {
  id: string
  name: string
}

export const fetchMachines = (ref: string | null) => request<MachinesView>(ref ? withRef('/machines', ref) : '/api/machines')

export const addMachine = (name: string, host: string, team = false, settings: MachineSettings = {}) => request<MachinesView>('/api/machines', { method: 'POST', ...json({ name, host, ...(team ? { account: 'team' } : {}), ...settings }) })

export const saveMachineSettings = (id: string, settings: MachineSettings) => request<MachinesView>('/api/machines/settings', { method: 'PUT', ...json({ id, useLast: settings.useLast === true, cpuLimit: settings.cpuLimit ?? null, vpnCheck: settings.vpnCheck ?? null }) })

export const removeMachine = (id: string) => request<MachinesView>(`/api/machines?id=${encodeURIComponent(id)}`, { method: 'DELETE' })

export const fetchMachineLoads = (fresh: boolean) => request<{ loads: MachineLoad[] }>(`/api/machines/load${fresh ? '?fresh=1' : ''}`)

export const fetchMachineStatuses = (fresh: boolean) => request<{ statuses: MachineStatus[]; notices?: string[] }>(`/api/machines/status${fresh ? '?fresh=1' : ''}`)

export const savePrMachine = (ref: string, machine: string) => request<MachinesView>(withRef('/machines/pr', ref), { method: 'PUT', ...json({ machine }) })

export const saveInvestigationMachine = (machine: string | null) => request<MachinesView>('/api/machines/investigations', { method: 'PUT', ...json({ machine }) })
export const saveProjectMachine = (ticket: string, machine: string) => request<MachinesView>('/api/machines/project', { method: 'PUT', ...json({ ticket, machine }) })

export const orchestratorEventsUrl = (ticket: string) => `/api/orchestrator/events?ticket=${encodeURIComponent(ticket)}`

const orchestratorPath = (path: string, ticket: string) => `/api/orchestrator${path}?ticket=${encodeURIComponent(ticket)}`

export const fetchOrchestrator = (ticket: string) => request<OrchestratorView>(orchestratorPath('', ticket))

export const fetchSentFromPr = (ticket: string) => request<{ sent: string[] }>(orchestratorPath('/from-pr', ticket))
export const sendFromPr = (ticket: string, pr: number, text: string) => request<{ sent: string[] }>(orchestratorPath('/from-pr', ticket), { method: 'POST', ...json({ pr, text }) })

export const runOrchestrator = (ticket: string, text: string, queue = false) => request<OrchestratorView>(orchestratorPath('/run', ticket), { method: 'POST', ...json({ text, queue }) })

export const stopOrchestrator = (ticket: string) => request<OrchestratorView>(orchestratorPath('/stop', ticket), { method: 'POST', ...json({}) })

export const resetOrchestrator = (ticket: string) => request<OrchestratorView>(orchestratorPath('/reset', ticket), { method: 'POST', ...json({}) })

const automationPath = (path: string, ticket: string) => `/api/automation${path}?ticket=${encodeURIComponent(ticket)}`

export const fetchAutomation = (ticket: string) => request<AutomationView>(automationPath('', ticket))

export const saveAutomationSettings = (ticket: string, settings: ProjectSettings) => request<AutomationView>(automationPath('/settings', ticket), { method: 'PUT', ...json(settings) })

export const saveBugHold = (ticket: string, bug: string, note: string | null) => request<AutomationView>(automationPath('/hold', ticket), { method: 'PUT', ...json({ bug, note }) })

export const pollAutomation = (ticket: string) => request<AutomationView>(automationPath('/poll', ticket), { method: 'POST', ...json({}) })

export const fetchImprovements = (ticket: string) => request<{ items: Improvement[] }>(automationPath('/improvements', ticket))

export const changeImprovement = (ticket: string, change: { id: string; ignored?: boolean; seen?: true; wait?: boolean }) => request<{ items: Improvement[] }>(automationPath('/improvements', ticket), { method: 'PUT', ...json(change) })

export const changeRollouts = (ticket: string, action: 'recheck' | 'hide', ids: string[]) => request<AutomationView>(automationPath('/rollouts', ticket), { method: 'POST', ...json({ action, ids }) })

export const fetchAutomationNotices = () => request<{ notices: ServerNotice[] }>('/api/automation/notices')

export const dismissAutomationNotice = (id: string) => request<{ notices: ServerNotice[] }>('/api/automation/dismiss', { method: 'POST', ...json({ id }) })

export const sendOrchestratorHandoff = (ticket: string, at: string, position: number) => request<OrchestratorView>(orchestratorPath('/handoff', ticket), { method: 'POST', ...json({ at, position }) })

export const runOrchestratorAction = (ticket: string, at: string, position: number, skip = false) => request<OrchestratorView>(orchestratorPath('/action', ticket), { method: 'POST', ...json({ at, position, skip }) })

export const moveTicket = (project: string, ticket: string, state: string) => request<{ moved: string }>(`/api/ticket/move?ticket=${encodeURIComponent(project)}`, { method: 'POST', ...json({ ticket, state }) })

export const relayOrchestratorAnswer = (ticket: string, at: string, position: number) => request<OrchestratorView>(orchestratorPath('/relay', ticket), { method: 'POST', ...json({ at, position }) })

export const fetchBugDetail = (id: string) => request<{ bug: BugDetail | null }>(`/api/automation/bug?id=${encodeURIComponent(id)}`)

export const fetchPeople = () => request<{ people: string[] }>('/api/automation/people')

export const fetchSlackChannels = () => request<SlackChannelsView>('/api/automation/slack-channels')

export const loadSlackChannels = (ticket: string) => request<SlackChannelsView>(automationPath('/slack-channels', ticket), { method: 'POST', ...json({}) })

export interface JobView extends Job {
  title: string
  summary: string
  needsYou: boolean
  next: JobRequest[]
  steps: StepView[] | null
}

const jobsPath = (path: string, ticket: string) => `/api/jobs${path}?ticket=${encodeURIComponent(ticket)}`

export interface AgentView {
  id: string
  ticket: string
  kind: string
  title: string
  subject: string
  state: 'queued' | 'running' | 'done' | 'failed' | 'stopped'
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  steps: StepView[] | null
  activity: string
  summary: string
  prUrl: string | null
  hasSession: boolean
  failure: string
  seen: boolean
  needsYou: boolean
  href: string
  continuedIn: { label: string; href: string } | null
  machine?: string | null
}

export const fetchAgents = () => request<{ jobs: AgentView[]; counts: AgentCounts }>('/api/agents')
export const fetchAgentCounts = () => request<{ counts: AgentCounts; devtests?: Record<string, DevtestBadge> }>('/api/agents/counts')
export const markAgentSeen = (id: string) => request<{ ok: true }>('/api/agents/seen', { method: 'POST', ...json({ id }) })
export const retryAgent = (id: string) => request<{ ok: true }>('/api/agents/retry', { method: 'POST', ...json({ id }) })
export const messageAgent = (id: string, text: string) => request<{ ok: true }>('/api/agents/message', { method: 'POST', ...json({ id, text }) })
export const fetchAgentTranscript = (id: string) => request<Transcript>(`/api/agents/transcript?id=${encodeURIComponent(id)}`)

export const fetchJobs = (ticket: string) => request<{ jobs: JobView[] }>(jobsPath('', ticket))

export const requestJob = (ticket: string, job: JobRequest) => request<{ jobs: JobView[] }>(jobsPath('', ticket), { method: 'POST', ...json(job) })

export const rewriteDevtest = (id: string) => request<{ ok: true }>('/api/jobs/rewrite', { method: 'POST', ...json({ id }) })
export const dismissDevtestBug = (ticket: string, id: string, title: string) => request<{ jobs: JobView[] }>(jobsPath('/dismiss-bug', ticket), { method: 'POST', ...json({ id, title }) })
export const stopJob = (ticket: string, id: string) => request<{ jobs: JobView[] }>(jobsPath('/stop', ticket), { method: 'POST', ...json({ id }) })

export interface WorkView extends WorkItem {
  running: boolean
  teamRunning: boolean
  machineName: string
  teamMachineName: string | null
  warning: string | null
  sessionsOpening?: string[]
}

export interface OpenTicket {
  id: string
  title: string
  url: string
  state: string
  updatedAt: string
  parent?: { id: string; title: string; url: string } | null
}

export interface AlertsView {
  alerts: AlertEntry[]
  loadedAt: string | null
  error: string | null
  loading: boolean
  machineName: string
  warning: string | null
}

const workPath = (route: string, id: string) => `/api/work${route}?id=${encodeURIComponent(id)}`

export const workEventsUrl = (id: string, team: boolean) => `${workPath('/events', id)}${team ? '&team=1' : ''}`

export const workRawUrl = (id: string, name: string, folder: 'files' | 'design') => `${workPath('/raw', id)}&folder=${folder}&name=${encodeURIComponent(name)}`

export const fetchWorkList = (all = false) => request<{ items: WorkView[] }>(all ? '/api/work?all=1' : '/api/work')
export const closeInvestigation = (id: string) => request<WorkView>(`/api/work/close?id=${encodeURIComponent(id)}`, { method: 'POST', ...json({}) })
export const closeQuietly = (id: string) => request<WorkView>(`/api/work/close-quietly?id=${encodeURIComponent(id)}`, { method: 'POST', ...json({}) })

export const createWork = (body: { kind: WorkKind; links: string[]; notes: string; title?: string; ticket?: string }) => request<WorkView>('/api/work', { method: 'POST', ...json(body) })

export const fetchWork = (id: string) => request<WorkView>(workPath('/item', id))
export const runAsYou = (id: string) => request<WorkView>(workPath('/run-as-you', id), { method: 'POST' })

export const updateWork = (id: string, change: Record<string, unknown>) => request<WorkView>(workPath('/item', id), { method: 'PUT', ...json(change) })
export const placeWork = (id: string, body: { project: string; create?: boolean } | { alone: true }) => request<{ work: WorkView; told: boolean | null; trouble: string | null }>(workPath('/place', id), { method: 'POST', ...json(body) })
export const fetchTrackPr = (ref: string, full: boolean, ticket = '') => request<TrackView>(`/api/track-pr?ref=${encodeURIComponent(ref)}${full ? '&full=1' : ''}${ticket ? `&ticket=${encodeURIComponent(ticket)}` : ''}`)
export const trackPr = (ref: string, body: { kind: TrackKind; ticket: string | null; project: string | null }) => request<{ id: string }>(`/api/track-pr?ref=${encodeURIComponent(ref)}`, { method: 'POST', ...json(body) })
export const promoteTask = (id: string, ticket: string) => request<WorkView>(workPath('/promote', id), { method: 'POST', ...json({ ticket }) })

export const addWorkFile = (id: string, file: { name: string; type: string; data: string }) => request<WorkView>(workPath('/file', id), { method: 'POST', ...json(file) })

export const runWorkStep = (id: string, body: { step: StepName } & Record<string, unknown>) => request<WorkView>(workPath('/step', id), { method: 'POST', ...json(body) })
export const startFreshLead = (id: string) => request<WorkView>(workPath('/fresh-lead', id), { method: 'POST', ...json({}) })
export const fetchBtw = (target: BtwTarget) => request<{ entries: BtwEntry[]; running: boolean }>(`/api/btw?${new URLSearchParams(Object.entries(target).map(([key, value]) => [key, String(value)])).toString()}`)
export const stopBtw = (target: BtwTarget, about: string) => request<{ entries: BtwEntry[]; running: boolean }>('/api/btw/stop', { method: 'POST', ...json({ target, about }) })
export const askBtw = (target: BtwTarget, question: string, over: { about?: string; prompt?: string } = {}) => request<{ entries: BtwEntry[]; running: boolean }>('/api/btw', { method: 'POST', ...json({ target, question, ...over }) })
export const unqueueWork = (id: string, at: string) => request<WorkView>(workPath('/unqueue', id), { method: 'POST', ...json({ at }) })
export const fetchLeads = () => request<{ leads: Record<string, string> }>('/api/work/leads')

export const stopWork = (id: string, team: boolean) => request<WorkView>(workPath('/stop', id), { method: 'POST', ...json({ team }) })

export const fetchWorkSpec = (id: string) => request<{ spec: string; plan: string; tasks: string; split: string }>(workPath('/spec', id))

export const fetchWorkAgents = (id: string) => request<{ agents: { name: string; state: string; machine: string }[] }>(workPath('/agents', id))

export const fetchAlerts = () => request<AlertsView>('/api/work/alerts')

export const removeAlert = (link: string) => request<AlertsView>('/api/work/alerts/remove', { method: 'POST', ...json({ link }) })
export const refreshAlerts = () => request<AlertsView>('/api/work/alerts', { method: 'POST', ...json({}) })

export const investigateAlert = (alert: { link: string; title: string; notes?: string }) => request<WorkView>('/api/work/investigate', { method: 'POST', ...json(alert) })

export const fetchTicketsForMe = (fresh: boolean) => request<{ tickets: OpenTicket[] | null; error: string | null }>(`/api/work/tickets${fresh ? '?fresh=1' : ''}`)

export const fetchFutureIdeas = () => request<{ ideas: FutureIdea[] }>('/api/future-ideas')

export const changeFutureIdea = (change: Record<string, unknown>) => request<{ ideas: FutureIdea[] }>('/api/future-ideas', { method: 'PUT', ...json(change) })

export const fetchActiveRuns = () => request<{ runs: { key: string; kind: string; startedAt: string; survivesRestart: boolean }[] }>('/api/runs/active')

export interface FixProgressView {
  ticket: string
  main: FixPrRow | null
  rows: FixPrRow[]
}

export const fetchFixProgress = (id: string) => request<FixProgressView>(`/api/work/fix-progress?id=${encodeURIComponent(id)}`)

export const watchFix = (id: string) => request<FixProgressView>(`/api/work/fix-watch?id=${encodeURIComponent(id)}`, { method: 'POST', ...json({}) })

export const fixAgain = (id: string) => request<FixProgressView>(`/api/work/fix-again?id=${encodeURIComponent(id)}`, { method: 'POST', ...json({}) })
