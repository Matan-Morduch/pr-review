import type { HubProject } from './hub'

export const ORCHESTRATOR_MODEL = 'claude-fable-5-2'
export const ORCHESTRATOR_FALLBACK = 'claude-opus-5-5'

export const MODEL_LABEL: Record<string, string> = {
  [ORCHESTRATOR_MODEL]: 'Fable 5.2',
  [ORCHESTRATOR_FALLBACK]: 'Opus 5.5',
}

export interface OrchestratorMessage {
  role: 'me' | 'claude'
  text: string
  at: string
  failed?: boolean
  model?: string
}

export interface OrchestratorView {
  ticket: string
  machine: string
  cwd: string | null
  started: boolean
  running: boolean
  model: string
  fallbackUntil: string | null
  messages: OrchestratorMessage[]
}

const RAN_OUT = /usage limit|rate limit|limit reached|quota|out of (extra )?usage|overloaded|at capacity|not available|unavailable|credit balance/i

export const ranOut = (errorText: string): boolean => RAN_OUT.test(errorText)

export const FALLBACK_FOR_MS = 60 * 60 * 1000

export const modelNow = (fallbackUntil: string | null, now: number): string =>
  fallbackUntil !== null && Date.parse(fallbackUntil) > now ? ORCHESTRATOR_FALLBACK : ORCHESTRATOR_MODEL

const ROLE = (project: HubProject) => `You are the orchestrator of project ${project.ticket}${project.title && project.title !== project.ticket ? ` ("${project.title}")` : ''} in Matan's PR review app.

Your job is to keep the whole project in view: its tickets, its pull requests, how they are stacked, what waits on what, and what should happen next. Matan talks to you in the project's console.

Rules:
- You do not write, change, commit or push code. You do not open, merge or close pull requests. You do not change tickets or send messages to anyone.
- Each pull request has its own Claude session that does the code work. When code work is needed, say which PR's session should do it and write the exact message for that session. Matan or the app hands it over.
- You may read the repository you are started in, and use read-only commands (git log, git diff, gh pr view) to answer.
- Every message starts with the current project state, made by the app. Trust it over your memory of earlier messages.
- Answer short and concrete. Lead with the conclusion. When something is unknown, say so.`

const prLine = (pr: HubProject['prs'][number], sessionOf: (number: number) => string | null) => {
  const state = pr.state === 'open' && pr.draft ? 'draft' : pr.state
  const session = sessionOf(pr.number)
  return `- #${pr.number} [${state}, review: ${pr.status}] ${pr.title} | ${pr.headRef} -> ${pr.baseRef}${pr.tickets.length > 0 ? ` | ${pr.tickets.join(', ')}` : ''}${pr.behindParent ? ' | behind its parent' : ''}${session ? ` | session ${session}` : ' | no session'}`
}

export const projectState = (project: HubProject, machine: string, sessionOf: (number: number) => string | null, at: string): string =>
  [
    `<project-state at="${at}" machine="${machine}">`,
    `Tickets (${project.tickets.length}):`,
    ...project.tickets.map((ticket) => `- ${ticket.id} [${ticket.state}] ${ticket.title}`),
    `Pull requests (${project.prs.length}):`,
    ...project.prs.map((pr) => prLine(pr, sessionOf)),
    '</project-state>',
  ].join('\n')

export const orchestratorPrompt = (input: { first: boolean; project: HubProject; machine: string; sessionOf: (number: number) => string | null; at: string; message: string }): string =>
  [input.first ? ROLE(input.project) : null, projectState(input.project, input.machine, input.sessionOf, input.at), `Message from Matan:\n${input.message}`].filter((part) => part !== null).join('\n\n')
