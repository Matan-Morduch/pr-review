import { TRY_KEY_PREFIX } from '../review/orderTry'
import { STEP_LABEL, type StepName } from '../work/work'

export interface AgentCounts {
  working: number
  failed: number
  needsYou: number
}

export const agentCounts = (agents: readonly { state: string; needsYou: boolean; seen: boolean }[]): AgentCounts => ({
  working: agents.filter((agent) => agent.state === 'running' || agent.state === 'queued').length,
  failed: agents.filter((agent) => agent.state === 'failed' && !agent.seen).length,
  needsYou: agents.filter((agent) => agent.state === 'done' && agent.needsYou).length,
})


const PR_RUN: Record<string, string> = {
  chat: 'Answering your message',
  review: 'Working through your review',
  order: 'Preparing the review',
  explain: 'Explaining a change',
  evidence: 'Reading what the tests show',
  ask: 'Answering a question on a line',
  reply: 'Answering a comment',
  restack: 'Updating the stack',
}

export interface RunDescription {
  title: string
  subject: string
  href: string
  ticket: string | null
}

export const describeRun = (key: string, kind: string, workTitles: Record<string, string>): RunDescription => {
  if (key.startsWith('btw:')) {
    const inner = key.slice(4)
    const pr = /^pr:(.+)$/.exec(inner)
    const job = /^job:(.+)$/.exec(inner)
    const under = pr ? describeRun(pr[1], 'chat', workTitles) : job ? { title: '', subject: 'another Claude', href: `?agent=${job[1]}`, ticket: null } : inner === 'improve' ? { title: '', subject: 'Your notes about this app', href: '?improve=1', ticket: null } : describeRun(inner, kind, workTitles)
    return { ...under, title: 'Your question' }
  }
  if (key.startsWith(TRY_KEY_PREFIX)) return { ...describeRun(key.slice(TRY_KEY_PREFIX.length), 'order', workTitles), title: 'Try of the review rules' }
  const work = /^work(?:-team)?:(w-[a-z0-9]+)$/.exec(key)
  if (work) return { title: kind === 'job:handover' ? STEP_LABEL.reply : kind === 'orchestrator' ? 'Claude on the project' : (STEP_LABEL[kind.replace(/^work:/, '') as StepName] ?? 'Claude at work'), subject: workTitles[work[1]] ?? work[1], href: `?work=${work[1]}`, ticket: null }
  const pr = /^(?:[a-z]+:)?([^/:\s]+\/[^#\s]+)#(\d+)$/.exec(key)
  if (pr) return { title: PR_RUN[kind.split(':')[0]] ?? 'Working on the PR', subject: `#${pr[2]}`, href: `?pr=${encodeURIComponent(`${pr[1]}#${pr[2]}`)}&tab=console`, ticket: null }
  const orchestrator = /^orchestrator:(.+)$/.exec(key)
  if (orchestrator) {
    const ticket = orchestrator[1].toUpperCase()
    return { title: 'Claude on the project', subject: ticket, href: `?project=${ticket}`, ticket }
  }
  if (key === 'work-alerts') return { title: 'Read the alert channels', subject: 'Slack', href: '?start=1&tab=alerts', ticket: null }
  return { title: 'Claude', subject: key, href: '?agents=1', ticket: null }
}

const HIDDEN_KINDS = new Set(['spec-sync', 'improvements'])

export const shownAgents = <T extends { kind: string }>(agents: readonly T[]): T[] => agents.filter((agent) => !HIDDEN_KINDS.has(agent.kind))
