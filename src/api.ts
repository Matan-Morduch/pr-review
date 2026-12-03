import type { Improvement } from './hub/improvements'
import type { Job, JobRequest } from './hub/jobs'
import type { SlackChannelsView } from './hub/slackChannels'
import type { AutomationView, ProjectSettings, ServerNotice } from './hub/automation'
import type { BuilderFinding } from './lib/builderCheck'
import type { OrchestratorView } from './hub/orchestrator'
import type { MachineLoad } from './hub/machinePick'
import type { BugDetail, Hub } from './hub/hub'
import type { PrRef } from './lib/prRef'
import type { Actor, TimelineItem } from './lib/timeline'
import type { OrderEntry } from './review/types'
import type { ViewedWire } from './lib/viewed'
import type { ImproveView } from './hub/improve'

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
    url: string
    author: Actor
    baseRef: string
    headRef: string
    headSha: string
    additions: number
    deletions: number
    changedFiles: number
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

export const fetchPr = (ref: string) => request<PrData>(`/api/pr?ref=${encodeURIComponent(ref)}`)

export const fetchConversation = (ref: string) =>
  request<{ items: TimelineItem[] }>(`/api/conversation?ref=${encodeURIComponent(ref)}`)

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
  worktrees: VmWorktree[]
  canCreate: boolean
}

export interface RunEvent {
  seq: number
  t: 'text' | 'tool' | 'done' | 'error'
  text: string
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
  state: 'ok' | 'login' | 'unreachable'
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
}

export const fetchMergeQueue = () => request<{ entries: MergeEntry[] }>('/api/merge-queue')

export const queueMerge = (ref: string) => request<{ entries: MergeEntry[] }>(withRef('/merge-queue', ref), { method: 'POST', ...json({}) })

export const cancelMerge = (ref: string) => request<{ entries: MergeEntry[] }>(withRef('/merge-queue', ref), { method: 'DELETE' })

export const fetchOrderingKeys = () => request<{ keys: string[] }>('/api/runs/ordering')

export const fetchHub = (fresh: boolean) => request<Hub>(`/api/hub${fresh ? '?fresh=1' : ''}`)

export const addHubProject = (ticket: string) => request<Hub>('/api/hub/projects', { method: 'POST', ...json({ ticket }) })

export const removeHubProject = (ticket: string) =>
  request<Hub>(`/api/hub/projects?ticket=${encodeURIComponent(ticket)}`, { method: 'DELETE' })

export const fetchConfig = () => request<{ linear: boolean }>('/api/config')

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

export const fetchExplain = (ref: string) => request<ExplainView>(withRef('/explain', ref))

export const runExplain = (ref: string, run: { worktree: string; headSha: string; baseRef: string; title: string }) =>
  request<ExplainView>(withRef('/explain/run', ref), { method: 'POST', ...json(run) })

export const stopExplain = (ref: string) => request<ExplainView>(withRef('/explain/stop', ref), { method: 'POST', ...json({}) })

export const explainEventsUrl = (ref: string) => withRef('/explain/events', ref)

export const explainPageUrl = (ref: string, version: string) => `${withRef('/explain/page', ref)}&v=${encodeURIComponent(version)}`

export interface WorktreeState {
  busy: boolean
  reason: string | null
  head: string | null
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
}

export interface TypeIndex {
  headSha: string
  uses: TypeUse[]
  impls?: TypeImpl[]
  errors: string[]
  tookMs: number
}

export const fetchTypeIndex = (ref: string, worktree: string, headSha: string, files: string[]) =>
  request<TypeIndex>('/api/typeindex', { method: 'POST', ...json({ ref, worktree, headSha, files }) })

export const closePr = (ref: string) => request<{ entries: MergeEntry[] }>(withRef('/pr/close', ref), { method: 'POST', ...json({}) })

export interface MachineInfo {
  id: string
  name: string
  host: string
  builtIn: boolean
}

export interface MachinesView {
  machines: MachineInfo[]
  defaultMachine: string
  projects: Record<string, string>
  prMachine: string | null
}

export interface MachineStatus extends VmStatus {
  id: string
  name: string
}

export const fetchMachines = (ref: string | null) => request<MachinesView>(ref ? withRef('/machines', ref) : '/api/machines')

export const addMachine = (name: string, host: string) => request<MachinesView>('/api/machines', { method: 'POST', ...json({ name, host }) })

export const removeMachine = (id: string) => request<MachinesView>(`/api/machines?id=${encodeURIComponent(id)}`, { method: 'DELETE' })

export const fetchMachineLoads = (fresh: boolean) => request<{ loads: MachineLoad[] }>(`/api/machines/load${fresh ? '?fresh=1' : ''}`)

export const fetchMachineStatuses = (fresh: boolean) => request<{ statuses: MachineStatus[] }>(`/api/machines/status${fresh ? '?fresh=1' : ''}`)

export const savePrMachine = (ref: string, machine: string) => request<MachinesView>(withRef('/machines/pr', ref), { method: 'PUT', ...json({ machine }) })

export const saveProjectMachine = (ticket: string, machine: string) => request<MachinesView>('/api/machines/project', { method: 'PUT', ...json({ ticket, machine }) })

export const orchestratorEventsUrl = (ticket: string) => `/api/orchestrator/events?ticket=${encodeURIComponent(ticket)}`

const orchestratorPath = (path: string, ticket: string) => `/api/orchestrator${path}?ticket=${encodeURIComponent(ticket)}`

export const fetchOrchestrator = (ticket: string) => request<OrchestratorView>(orchestratorPath('', ticket))

export const runOrchestrator = (ticket: string, text: string) => request<OrchestratorView>(orchestratorPath('/run', ticket), { method: 'POST', ...json({ text }) })

export const stopOrchestrator = (ticket: string) => request<OrchestratorView>(orchestratorPath('/stop', ticket), { method: 'POST', ...json({}) })

export const resetOrchestrator = (ticket: string) => request<OrchestratorView>(orchestratorPath('/reset', ticket), { method: 'POST', ...json({}) })

const automationPath = (path: string, ticket: string) => `/api/automation${path}?ticket=${encodeURIComponent(ticket)}`

export const fetchAutomation = (ticket: string) => request<AutomationView>(automationPath('', ticket))

export const saveAutomationSettings = (ticket: string, settings: ProjectSettings) => request<AutomationView>(automationPath('/settings', ticket), { method: 'PUT', ...json(settings) })

export const saveBugHold = (ticket: string, bug: string, note: string | null) => request<AutomationView>(automationPath('/hold', ticket), { method: 'PUT', ...json({ bug, note }) })

export const pollAutomation = (ticket: string) => request<AutomationView>(automationPath('/poll', ticket), { method: 'POST', ...json({}) })

export const fetchImprovements = (ticket: string) => request<{ items: Improvement[] }>(automationPath('/improvements', ticket))

export const changeImprovement = (ticket: string, change: { id: string; ignored?: boolean; seen?: true }) => request<{ items: Improvement[] }>(automationPath('/improvements', ticket), { method: 'PUT', ...json(change) })

export const changeRollouts = (ticket: string, action: 'recheck' | 'hide', ids: string[]) => request<AutomationView>(automationPath('/rollouts', ticket), { method: 'POST', ...json({ action, ids }) })

export const fetchAutomationNotices = () => request<{ notices: ServerNotice[] }>('/api/automation/notices')

export const dismissAutomationNotice = (id: string) => request<{ notices: ServerNotice[] }>('/api/automation/dismiss', { method: 'POST', ...json({ id }) })

export const sendOrchestratorHandoff = (ticket: string, at: string, position: number) => request<OrchestratorView>(orchestratorPath('/handoff', ticket), { method: 'POST', ...json({ at, position }) })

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
}

const jobsPath = (path: string, ticket: string) => `/api/jobs${path}?ticket=${encodeURIComponent(ticket)}`

export const fetchJobs = (ticket: string) => request<{ jobs: JobView[] }>(jobsPath('', ticket))

export const requestJob = (ticket: string, job: JobRequest) => request<{ jobs: JobView[] }>(jobsPath('', ticket), { method: 'POST', ...json(job) })

export const stopJob = (ticket: string, id: string) => request<{ jobs: JobView[] }>(jobsPath('/stop', ticket), { method: 'POST', ...json({ id }) })
