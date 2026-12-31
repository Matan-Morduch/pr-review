import { terminalsOf } from './terminals.ts'

export interface HerdrMachine {
  id: string
  name: string
}

export interface SessionOwner {
  id: string
  title: string
  ticket: string | null
  sessions: readonly { name: string; machine: string; at: string; error?: string }[]
}

const SHOWN_STATUS = new Set(['working', 'blocked'])
const TICKET_IN_NAME = /^([a-z][a-z0-9]*-\d+)/

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

const askedBy = (machine: string, agent: Record<string, unknown>) => {
  const [terminal] = terminalsOf(machine, [agent])
  return terminal?.questions[0]?.question ?? terminal?.about
}

export const herdrAgentRows = (machine: HerdrMachine, agents: readonly Record<string, unknown>[], owners: readonly SessionOwner[]) =>
  agents.flatMap((agent) => {
    const name = text(agent.name)
    const status = text(agent.agent_status)
    if (!name || !SHOWN_STATUS.has(status)) return []
    const opened = owners.flatMap((owner) => owner.sessions.filter((session) => session.name === name && session.machine === machine.id && !session.error).map((session) => ({ owner, at: session.at })))
    const latest = opened.sort((left, right) => right.at.localeCompare(left.at))[0]
    const ticket = latest?.owner.ticket ?? TICKET_IN_NAME.exec(name)?.[1].toUpperCase() ?? ''
    const blocked = status === 'blocked'
    return [
      {
        id: `herdr:${machine.id}:${name}`,
        ticket,
        kind: 'herdr',
        title: `Claude on ${name}`,
        subject: (blocked && askedBy(machine.id, agent)) || text(agent.terminal_title_stripped) || latest?.owner.title || name,
        state: 'running' as const,
        createdAt: latest?.at ?? '',
        startedAt: latest?.at ?? null,
        finishedAt: null,
        steps: null,
        activity: blocked ? `Waits for your answer on ${machine.name}` : `Working on ${machine.name}`,
        summary: '',
        prUrl: null,
        hasSession: false,
        sessionId: null,
        failure: '',
        seen: true,
        needsYou: blocked,
        href: latest ? `?work=${latest.owner.id}` : ticket ? `?project=${ticket}` : '?agents=1',
        continuedIn: null,
        machine: machine.id as string | null,
      },
    ]
  })

export type HerdrRow = ReturnType<typeof herdrAgentRows>[number]
