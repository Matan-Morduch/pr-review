// What Claude in the terminals of the machines does now, as the last reading said.
export interface TerminalQuestion {
  question: string
  // More than one choice may be picked.
  many: boolean
  options: { label: string; detail: string }[]
}

export interface Terminal {
  machine: string
  name: string
  state: 'working' | 'asks' | 'stopped' | 'unknown'
  // When its conversation last grew.
  lastAt: string | null
  questions: TerminalQuestion[]
  askedAt: string | null
  // Which question it is, so an answer never lands on a later one.
  askId: string | null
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
  return (Array.isArray(found) ? (found as Record<string, unknown>[]) : []).flatMap((entry) => (text(entry.question) ? [{ question: text(entry.question), many: entry.many === true, options: (Array.isArray(entry.options) ? (entry.options as Record<string, unknown>[]) : []).map((option) => ({ label: text(option.label), detail: text(option.detail) })).filter((option) => option.label) }] : []))
}

export const terminalsOf = (machine: string, agents: readonly Record<string, unknown>[]): Terminal[] =>
  agents.flatMap((agent) =>
    text(agent.name)
      ? [{ machine, name: text(agent.name), state: STATE[text(agent.agent_status)] ?? 'unknown', lastAt: text(agent.last_at) || null, questions: questionsOf(agent.ask), askedAt: text((agent.ask as { at?: unknown } | null | undefined)?.at) || null, askId: text((agent.ask as { id?: unknown } | null | undefined)?.id) || null }]
      : [],
  )

// Quiet for less than this may be a build in the background, so it is not called stopped yet.
const QUIET_MS = 30 * 60_000

export type TerminalNow = { state: 'working' | 'unknown' } | { state: 'closed' } | { state: 'stopped'; since: string } | { state: 'asks'; questions: TerminalQuestion[]; askId: string | null; since: string | null }

export const terminalNow = (reading: TerminalReading | undefined, session: { machine: string; name: string }, now: number): TerminalNow => {
  if (!reading?.machines.includes(session.machine)) return { state: 'unknown' }
  const found = reading.terminals.find((terminal) => terminal.machine === session.machine && terminal.name === session.name)
  if (!found) return { state: 'closed' }
  if (found.state === 'asks') return { state: 'asks', questions: found.questions, askId: found.askId, since: found.askedAt ?? found.lastAt }
  if (found.state === 'stopped' && found.lastAt !== null && now - Date.parse(found.lastAt) > QUIET_MS) return { state: 'stopped', since: found.lastAt }
  return { state: found.state === 'unknown' ? 'unknown' : 'working' }
}

// One line: a terminal takes several lines as pasted text, which Claude may read as someone else's words.
export const answerText = (questions: readonly Pick<TerminalQuestion, 'question'>[], answers: readonly string[]): string => {
  const line = (words: string) => words.replace(/\s+/g, ' ').trim()
  const said = questions.map((entry, position) => (questions.length === 1 ? line(answers[position]) : `(${position + 1}) ${line(entry.question).slice(0, 160)}: ${line(answers[position])}`)).join(' ')
  return `My answer to what you just asked, sent from the app, which closed the question to send it: ${said} Go on with it and do not ask it again.`
}
