import type { HubProject } from './hub'

export const ORCHESTRATOR_MODEL = 'claude-opus-5-5'

export const MODEL_LABEL: Record<string, string> = {
  'claude-fable-5-2': 'Fable 5.2',
  [ORCHESTRATOR_MODEL]: 'Opus 5.5',
}

export type HandoffState = 'proposed' | 'sent' | 'answered' | 'failed'

export interface Handoff {
  number: number
  text: string
  state: HandoffState
  answer?: string
  relayed?: boolean
}

export interface OrchestratorMessage {
  role: 'me' | 'claude'
  text: string
  at: string
  failed?: boolean
  model?: string
  fromApp?: boolean
  handoffs?: Handoff[]
}

const HANDOFF = /<send-to-pr number="(\d+)">([\s\S]*?)<\/send-to-pr>/g
export const MAX_RELAY_HOPS = 3
const MAX_ANSWER_CHARS = 8000

export const parseHandoffs = (answer: string): { text: string; handoffs: Handoff[] } => {
  const handoffs: Handoff[] = []
  const text = answer.replace(HANDOFF, (_whole, number: string, body: string) => {
    if (body.trim()) handoffs.push({ number: Number(number), text: body.trim(), state: 'proposed' })
    return ''
  })
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), handoffs }
}

export const handoffPrompt = (ticket: string, text: string): string =>
  [`Message from the orchestrator of project ${ticket}, handed to you by the PR review app on Matan's behalf. Treat it like a message from Matan. When you are done, end with a short summary of what you did and what is still open; that summary goes back to the orchestrator.`, '', text].join('\n')

export const relayText = (number: number, failed: boolean, answer: string): string =>
  `${failed ? `The session of #${number} failed` : `Answer from the session of #${number}`} (carried back by the app):\n\n${answer.slice(0, MAX_ANSWER_CHARS) || 'No answer.'}`

export const HANDOFF_RULE =
  'To hand work to the Claude session of a PR, end your answer with one block per PR: <send-to-pr number="123">the exact message for that session</send-to-pr>. Only for a PR listed with a session. The app delivers it (after Matan\'s click, unless automatic actions are on) and brings the answer back to you.'

export interface OrchestratorView {
  ticket: string
  machine: string
  cwd: string | null
  started: boolean
  running: boolean
  model: string
  messages: OrchestratorMessage[]
}

const ROLE = (project: HubProject) => `You are the orchestrator of project ${project.ticket}${project.title && project.title !== project.ticket ? ` ("${project.title}")` : ''} in Matan's PR review app.

Your job is to keep the whole project in view: its tickets, its pull requests, how they are stacked, what waits on what, and what should happen next. Matan talks to you in the project's console.

Rules:
- You do not write, change, commit or push code. You do not open, merge or close pull requests. You do not change tickets or send messages to anyone.
- Each pull request has its own Claude session that does the code work. When code work is needed, say which PR's session should do it and write the exact message for that session in a send-to-pr block (explained under the project state). The app hands it over.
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
    HANDOFF_RULE,
  ].join('\n')

export const orchestratorPrompt = (input: { first: boolean; project: HubProject; machine: string; sessionOf: (number: number) => string | null; at: string; message: string; improvements?: string }): string =>
  [input.first ? ROLE(input.project) : null, projectState(input.project, input.machine, input.sessionOf, input.at), input.improvements || null, `Message from Matan:\n${input.message}`]
    .filter((part) => part !== null)
    .join('\n\n')

const TO_ORCHESTRATOR = /<send-to-orchestrator>([\s\S]*?)<\/send-to-orchestrator>/g
const MAX_TO_ORCHESTRATOR = 8000

export const withOrchestratorRule = (prompt: string, ticket: string): string =>
  `${prompt}\n\n(From the PR review app: this pull request belongs to project ${ticket}, which has an orchestrator: one Claude session that keeps the whole project in view and can hand work to the sessions of its other pull requests. To write to it, put the message in a block at the end of your answer: <send-to-orchestrator>your message</send-to-orchestrator>. The app shows it to Matan, who sends it. Use it only when the orchestrator should know or plan something, for example a stacked pull request.)`

export const splitToOrchestrator = (answer: string): { text: string; messages: string[] } => {
  const messages: string[] = []
  const text = answer.replace(TO_ORCHESTRATOR, (_whole, body: string) => {
    if (body.trim()) messages.push(body.trim().slice(0, MAX_TO_ORCHESTRATOR))
    return ''
  })
  return { text: messages.length > 0 ? text.replace(/\n{3,}/g, '\n\n').trim() : answer, messages }
}

export const fromPrKey = (pr: number, text: string) => `${pr}:${text.trim().slice(0, 300)}`

export const fromPrText = (number: number, text: string): string => `Message from the Claude session of #${number} (carried by the app):\n\n${text}`
