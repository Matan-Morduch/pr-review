import { parseJobResult } from '../hub/jobs'
import type { StepView } from '../hub/agentSteps'
import type { OpenedSession } from './sessions'
import type { WaitingSession } from './waiting'
import { type CommandRun, keptForOwner, parseRunAsYou, type RunAsYou } from './runAsYou'

export interface TaskStep {
  id: string
  title: string
  detail: string
  asksFirst: boolean
}

export interface TaskReport {
  status: 'done' | 'waiting' | 'blocked'
  summary: string
  waitingFor: string
  tested: string
  logs: string
  prUrl: string | null
  ticket: string | null
  options?: ReportOption[]
  recommended?: string | null
  runAsYou?: RunAsYou
}

export interface ReportOption {
  key: string
  label: string
  detail: string
}

export interface TaskState {
  plan: TaskStep[]
  found: Record<string, string>
  questions: string[]
  approvedAt: string | null
  reached: Record<string, string>
  report: TaskReport | null
  commandRun?: CommandRun | null
}

const text = (value: unknown, max = 2000): string => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const MAX_STEPS = 12

export const parseTaskPlan = (answer: string): Pick<TaskState, 'plan' | 'found' | 'questions'> | null => {
  const parsed = parseJobResult(answer)
  if (!parsed || !Array.isArray(parsed.plan)) return null
  const plan = parsed.plan
    .filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null)
    .map((entry) => ({ title: text(entry.title, 160), detail: text(entry.detail, 600), asksFirst: entry.asksFirst === true }))
    .filter((step) => step.title)
    .slice(0, MAX_STEPS)
    .map((step, index) => ({ id: `s${index + 1}`, ...step }))
  if (plan.length === 0) return null
  const found = typeof parsed.found === 'object' && parsed.found !== null ? Object.fromEntries(Object.entries(parsed.found).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '').map(([key, value]) => [key.slice(0, 40), value.slice(0, 300)])) : {}
  const questions = Array.isArray(parsed.questions) ? parsed.questions.map((question) => text(question, 400)).filter(Boolean).slice(0, 10) : []
  return { plan, found, questions }
}

export const parseTaskReport = (answer: string): TaskReport | null => {
  const parsed = parseJobResult(answer)
  if (!parsed || typeof parsed.summary !== 'string') return null
  const status = parsed.status === 'done' || parsed.status === 'waiting' ? parsed.status : 'blocked'
  const prUrl = text(parsed.prUrl, 300)
  const ticket = text(parsed.ticket, 40)
  const options = (Array.isArray(parsed.options) ? parsed.options : [])
    .filter((option): option is Record<string, unknown> => typeof option === 'object' && option !== null)
    .map((option, index) => ({ key: text(option.key, 4) || String(index + 1), label: text(option.label, 300), detail: text(option.detail, 600) }))
    .filter((option) => option.label)
    .slice(0, 4)
  const asked = parseRunAsYou(parsed.runAsYou)
  const runAsYou = asked && !keptForOwner(asked.command) ? asked : null
  const recommended = options.some((option) => option.key === parsed.recommended) ? (parsed.recommended as string) : null
  return { status, summary: text(parsed.summary, 3000), waitingFor: text(parsed.waitingFor, 600), tested: text(parsed.tested, 2000), logs: text(parsed.logs, 2000), prUrl: /\/pull\/\d+/.test(prUrl) ? prUrl : null, ticket: /^[A-Z][A-Z0-9]+-\d+$/.test(ticket) ? ticket : null, options, recommended, ...(runAsYou ? { runAsYou } : {}) }
}

export type TaskStepState = StepView['state'] | 'waiting'

// The step Claude is on or waits at: the first open one after the last step it reported done (-1 when none is left).
export const waitingStep = (plan: readonly TaskStep[], reached: Record<string, string>): number => {
  const last = plan.findLastIndex((step) => step.id in reached)
  return plan.findIndex((step, index) => index > last && !(step.id in reached))
}

export const extraSteps = (plan: readonly TaskStep[], reached: Record<string, string>): { key: string; note: string }[] => {
  const planned = new Set(plan.map((step) => step.id))
  return Object.entries(reached).filter(([key]) => !planned.has(key)).map(([key, note]) => ({ key, note }))
}

export const taskSteps = (plan: readonly TaskStep[], reached: Record<string, string>, run: 'running' | 'done' | 'failed' | 'idle', report: TaskReport | null): (Omit<StepView, 'state'> & { state: TaskStepState })[] => {
  const firstOpen = waitingStep(plan, reached)
  const finished = report?.status === 'done' && run !== 'running'
  const lastDone = plan.findLastIndex((step) => step.id in reached)
  return plan.map((step, index) => {
    const base = { key: step.id, label: step.title, note: reached[step.id] ?? '' }
    if (finished || step.id in reached) return { ...base, state: 'done' }
    if (index < lastDone) return { ...base, state: 'done', note: `done before step ${lastDone + 1}` }
    if (index !== firstOpen) return { ...base, state: 'next' }
    if (run === 'running') return { ...base, state: 'now' }
    if (run === 'failed') return { ...base, state: 'failed' }
    if (report?.status === 'waiting') return { ...base, state: 'waiting' }
    return { ...base, state: 'next' }
  })
}

type TaskFacts = { task: TaskState | null; sessions?: readonly OpenedSession[]; waiting?: readonly WaitingSession[] }

const openedAt = (item: TaskFacts): string | null => item.sessions?.find((session) => !session.error)?.at ?? item.waiting?.[0]?.since ?? null

// The owner can also say "go" in the chat: a task whose Claude opened sessions to build it has started, whatever the button says.
export const taskStartedAt = (item: TaskFacts): string | null => (item.task ? (item.task.approvedAt ?? openedAt(item)) : null)

// Started in the chat, and the plan is still the one from before that.
export const hasOldPlan = (item: TaskFacts): boolean => item.task !== null && item.task.approvedAt === null && openedAt(item) !== null

export const builtInSessions = (item: TaskFacts): number => new Set((item.sessions ?? []).filter((session) => !session.error).map((session) => session.name)).size

const stepsDone = (answer: string): Record<string, string> => {
  const steps = parseJobResult(answer)?.plan
  if (!Array.isArray(steps)) return {}
  return Object.fromEntries(steps.filter((step) => text(step?.title, 160)).slice(0, MAX_STEPS).flatMap((step, index) => (step.done === true ? [[`s${index + 1}`, '']] : [])))
}

export const afterTaskChat = (task: TaskState, answer: string, startedAt: string | null, at: string): TaskState => {
  const plan = parseTaskPlan(answer)
  const report = parseTaskReport(answer)
  const said = parseJobResult(answer)?.started === true || report !== null
  const next = plan ? { ...task, plan: plan.plan, found: { ...task.found, ...plan.found }, questions: plan.questions, reached: stepsDone(answer) } : task
  return { ...next, approvedAt: task.approvedAt ?? (plan || said ? (startedAt ?? (said ? at : null)) : null), report: report ?? task.report }
}
