// What Claude in the terminals of the machines does now, as the last reading said.
export interface TerminalQuestion {
  question: string
  // More than one choice may be picked.
  many: boolean
  options: { label: string; detail: string }[]
}

// What the app read from the screen of a Claude that waits for something its log does not hold, such as a permission.
export interface ScreenAsk {
  id: string
  // A question takes an answer; a permission is allowed or refused.
  kind: 'question' | 'permission'
  // A part of it does not fit on the screen.
  isCut: boolean
  text: string
  about: string
  // What Claude wants to do, whole, when its log says so for sure.
  wanted: { tool: string; text: string } | null
  // Empty when the app cannot read them for sure.
  choices: string[]
  takesText: boolean
}

export interface Terminal {
  machine: string
  name: string
  folder: string | null
  state: 'working' | 'asks' | 'stopped' | 'unknown'
  // When its conversation last grew.
  lastAt: string | null
  questions: TerminalQuestion[]
  askedAt: string | null
  // Which question it is, so an answer never lands on a later one.
  askId: string | null
  // The first words of what its screen asks, when it is no question of the log.
  about: string | null
}

export interface TerminalReading {
  // The machines that answered: only there does a missing terminal mean that it is closed.
  machines: string[]
  terminals: Terminal[]
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const STATE: Record<string, Terminal['state']> = { working: 'working', blocked: 'asks', done: 'stopped', idle: 'stopped' }

export const questionsOf = (ask: unknown): TerminalQuestion[] => {
  const found = (ask as { questions?: unknown } | null | undefined)?.questions
  return (Array.isArray(found) ? (found as Record<string, unknown>[]) : []).flatMap((entry) => (text(entry.question) ? [{ question: text(entry.question), many: entry.many === true, options: (Array.isArray(entry.options) ? (entry.options as Record<string, unknown>[]) : []).map((option) => ({ label: text(option.label), detail: text(option.detail) })).filter((option) => option.label) }] : []))
}

// Of several questions only the first is read here; the sheet reads them all.
const tabsOf = (agent: Record<string, unknown>) => ((agent.ask as { tabs?: unknown[] } | null | undefined)?.tabs?.length ?? 0) > 0

export const terminalsOf = (machine: string, agents: readonly Record<string, unknown>[]): Terminal[] =>
  agents.flatMap((agent) =>
    text(agent.name)
      ? [{ machine, name: text(agent.name), folder: text(agent.cwd) || null, state: STATE[text(agent.agent_status)] ?? 'unknown', lastAt: text(agent.last_at) || null, questions: questionsOf(agent.ask), askedAt: text((agent.ask as { at?: unknown } | null | undefined)?.at) || null, askId: tabsOf(agent) ? null : text((agent.ask as { id?: unknown } | null | undefined)?.id) || null, about: text((agent.screen as { about?: unknown } | null | undefined)?.about) || null }]
      : [],
  )

// Quiet for less than this may be a build in the background, so it is not called stopped yet.
const QUIET_MS = 30 * 60_000

export type TerminalNow = { state: 'working' | 'unknown' } | { state: 'closed' } | { state: 'stopped'; since: string } | { state: 'asks'; questions: TerminalQuestion[]; askId: string | null; about: string | null; since: string | null }

export const terminalNow = (reading: TerminalReading | undefined, session: { machine: string; name: string }, now: number): TerminalNow => {
  if (!reading?.machines.includes(session.machine)) return { state: 'unknown' }
  const found = reading.terminals.find((terminal) => terminal.machine === session.machine && terminal.name === session.name)
  if (!found) return { state: 'closed' }
  if (found.state === 'asks') return { state: 'asks', questions: found.questions, askId: found.askId, about: found.about, since: found.askedAt ?? found.lastAt }
  if (found.state === 'stopped' && found.lastAt !== null && now - Date.parse(found.lastAt) > QUIET_MS) return { state: 'stopped', since: found.lastAt }
  return { state: found.state === 'unknown' ? 'unknown' : 'working' }
}

// `tabs` names all questions while only the page on the screen is read.
export interface SessionAsk {
  id: string
  questions: TerminalQuestion[]
  tabs: string[]
}

export type Look =
  | { state: 'closed' }
  | ({ stamp: string; said: string; did: string; title: string; lastAt: string | null } & ({ state: 'stopped' | 'working' | 'unknown' } | { state: 'asks'; ask: SessionAsk | null; screen: ScreenAsk | null }))

// The machine's answer, read defensively: an older or broken one must not break the page.
export const lookOf = (raw: Record<string, unknown>): Look => {
  const state = text(raw.state)
  if (state === 'closed') return { state }
  const seen = { stamp: text(raw.stamp), said: text(raw.said), did: text(raw.did), title: text(raw.title), lastAt: text(raw.lastAt) || null }
  if (state !== 'asks') return { ...seen, state: state === 'stopped' || state === 'working' ? state : 'unknown' }
  const questions = questionsOf(raw.ask)
  const id = text((raw.ask as { id?: unknown } | null)?.id)
  const listed = (raw.ask as { tabs?: unknown } | null)?.tabs
  const tabs = (Array.isArray(listed) ? listed : []).map(String)
  const screen = raw.screen as Record<string, unknown> | null | undefined
  const wanted = screen?.wanted as Record<string, unknown> | null | undefined
  return {
    ...seen,
    state,
    ask: id && (questions.length > 0 || tabs.length > 0) ? { id, questions, tabs } : null,
    screen: screen && text(screen.id)
      ? { id: text(screen.id), kind: screen.kind === 'question' ? 'question' : 'permission', isCut: screen.isCut === true, text: String(screen.text ?? ''), about: text(screen.about), wanted: wanted ? { tool: text(wanted.tool), text: String(wanted.text ?? '') } : null, choices: (Array.isArray(screen.choices) ? screen.choices : []).map(String), takesText: screen.takesText !== false }
      : null,
  }
}

export type ChoiceKind = 'text' | 'once' | 'more' | 'no' | 'other'

// "Yes, and always allow…" allows more than what stands on the screen, so it is never offered like a plain yes.
const MORE = /don.?t ask|always|auto mode|bypass|accept edits|auto-accept|for this session|during this session|all (edits|commands)|from now on/i
// An entry you type into is no button: pressing it would only open a field on that machine.
const FREE_TEXT = /^(type (something|here|your)|chat about this|tell claude\b|something else$|other$)/i
export const choiceKind = (label: string): ChoiceKind => (FREE_TEXT.test(label) ? 'text' : /^(no|deny|reject|cancel|exit)\b/i.test(label) ? 'no' : MORE.test(label) ? 'more' : /^(yes|allow|proceed|ok)\b/i.test(label) ? 'once' : 'other')

const oneLine = (words: string) => words.replace(/\s+/g, ' ').trim()

export const GO_ON = 'Go on with it from where you stopped.'
const GO_ON_TO_PR = 'Go on with it from where you stopped, until your pull request is open.'

export const sayText = (words: string, isPart: boolean): string => oneLine(words) || (isPart ? GO_ON_TO_PR : GO_ON)
export const refuseText = (words: string): string => `I said no to what you just wanted to do, from the app. ${oneLine(words)}`

// One line: a terminal takes several lines as pasted text, which Claude may read as someone else's words.
export const answerText = (questions: readonly Pick<TerminalQuestion, 'question'>[], answers: readonly string[]): string => {
  const line = oneLine
  const said = questions.map((entry, position) => (questions.length === 1 ? line(answers[position]) : `(${position + 1}) ${line(entry.question).slice(0, 160)}: ${line(answers[position])}`)).join(' ')
  return `My answer to what you just asked, sent from the app, which closed the question to send it: ${said} Go on with it and do not ask it again.`
}
