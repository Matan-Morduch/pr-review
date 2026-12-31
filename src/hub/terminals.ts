// What Claude in the terminals of the machines does now, as the last reading said.
export interface TerminalQuestion {
  question: string
  options: string[]
}

export interface Terminal {
  machine: string
  name: string
  state: 'working' | 'asks' | 'stopped' | 'unknown'
  // When its conversation last grew.
  lastAt: string | null
  questions: TerminalQuestion[]
  askedAt: string | null
}

export interface TerminalReading {
  // The machines that answered: only there does a missing terminal mean that it is closed.
  machines: string[]
  terminals: Terminal[]
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const STATE: Record<string, Terminal['state']> = { working: 'working', blocked: 'asks', done: 'stopped', idle: 'stopped' }

const questionsOf = (ask: unknown): TerminalQuestion[] => {
  const found = (ask as { questions?: unknown } | null | undefined)?.questions
  return (Array.isArray(found) ? (found as Record<string, unknown>[]) : []).flatMap((entry) => (text(entry.question) ? [{ question: text(entry.question), options: (Array.isArray(entry.options) ? entry.options : []).map(text).filter(Boolean) }] : []))
}

export const terminalsOf = (machine: string, agents: readonly Record<string, unknown>[]): Terminal[] =>
  agents.flatMap((agent) =>
    text(agent.name)
      ? [{ machine, name: text(agent.name), state: STATE[text(agent.agent_status)] ?? 'unknown', lastAt: text(agent.last_at) || null, questions: questionsOf(agent.ask), askedAt: text((agent.ask as { at?: unknown } | null | undefined)?.at) || null }]
      : [],
  )

// Quiet for less than this may be a build in the background, so it is not called stopped yet.
const QUIET_MS = 30 * 60_000

export type TerminalNow = { state: 'working' | 'unknown' } | { state: 'closed' } | { state: 'stopped'; since: string } | { state: 'asks'; questions: TerminalQuestion[]; since: string | null }

export const terminalNow = (reading: TerminalReading | undefined, session: { machine: string; name: string }, now: number): TerminalNow => {
  if (!reading?.machines.includes(session.machine)) return { state: 'unknown' }
  const found = reading.terminals.find((terminal) => terminal.machine === session.machine && terminal.name === session.name)
  if (!found) return { state: 'closed' }
  if (found.state === 'asks') return { state: 'asks', questions: found.questions, since: found.askedAt ?? found.lastAt }
  if (found.state === 'stopped' && found.lastAt !== null && now - Date.parse(found.lastAt) > QUIET_MS) return { state: 'stopped', since: found.lastAt }
  return { state: found.state === 'unknown' ? 'unknown' : 'working' }
}
