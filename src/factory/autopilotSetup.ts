import { type ActionId, cleanLevels, isAction, type Level, type Levels, newLevels, rowOf } from './autopilot'

export type SetupKind = 'project' | 'bug' | 'task'
export type Answers = Partial<Record<ActionId, Level>>

export interface Question {
  action: ActionId
  text: string
}

const QUESTIONS: Record<SetupKind, Question[]> = {
  project: [
    { action: 'feature-check', text: 'Dev test the whole feature on demo when all its PRs are merged?' },
    { action: 'investigate', text: 'Look into new bugs of this project? Read-only.' },
    { action: 'check-demo', text: 'Check bug fixes on demo once they roll out?' },
    { action: 'fix', text: 'Open a draft fix PR for a bug when confident?' },
  ],
  bug: [
    { action: 'fix', text: 'Open a draft fix PR when confident?' },
    { action: 'check-demo', text: 'Check the fix on demo once it rolls out?' },
  ],
  task: [],
}

export const questionsOf = (kind: SetupKind): Question[] => QUESTIONS[kind]

export const firstAnswers = (kind: SetupKind): Answers => Object.fromEntries(QUESTIONS[kind].map(({ action }) => [action, 'ask' as Level]))

export const cleanAnswers = (kind: SetupKind, value: unknown): Answers => {
  const given = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  return Object.fromEntries(QUESTIONS[kind].flatMap(({ action }) => (rowOf(action).levels.includes(given[action] as Level) ? [[action, given[action] as Level]] : [])))
}

export const answersOf = (kind: SetupKind, usual: unknown): Answers => ({ ...firstAnswers(kind), ...cleanAnswers(kind, usual) })

// Rows whose default moved: a project that never chose one reads the new default.
const MOVED: readonly ActionId[] = ['feature-check']

export interface StoredPolicy {
  levels: unknown
  chosen?: unknown
}

const rawLevel = (entry: StoredPolicy, action: ActionId): unknown => (typeof entry.levels === 'object' && entry.levels !== null ? (entry.levels as Record<string, unknown>)[action] : undefined)

// Before choices were kept, Ask me or Never on a moved row could only be yours, while By itself was filled in for it.
export const chosenOf = (entry: StoredPolicy): ActionId[] =>
  Array.isArray(entry.chosen) ? entry.chosen.filter(isAction) : MOVED.filter((action) => rawLevel(entry, action) === 'ask' || rawLevel(entry, action) === 'never')

export const unanswered = (entry: StoredPolicy): ActionId[] => {
  const chosen = chosenOf(entry)
  return MOVED.filter((action) => !chosen.includes(action))
}

export const settledLevels = (entry: StoredPolicy): Levels => {
  const levels = cleanLevels(entry.levels, newLevels())
  const open = unanswered(entry)
  return Object.fromEntries(Object.entries(levels).map(([action, level]) => [action, open.includes(action as ActionId) ? rowOf(action as ActionId).start : level])) as Levels
}

export const withChosen = (chosen: readonly ActionId[], added: readonly ActionId[]): ActionId[] => [...chosen, ...added.filter((action) => !chosen.includes(action))]

export const withAnswers = (entry: StoredPolicy, answers: Answers): { levels: Levels; chosen: ActionId[] } => ({
  levels: cleanLevels(answers, settledLevels(entry)),
  chosen: withChosen(chosenOf(entry), Object.keys(answers).filter(isAction)),
})

interface TrackedProject {
  ticket: string
  title: string
  tickets: readonly { id: string }[]
}

export const inheritedFrom = (projects: readonly TrackedProject[], ticket: string | null): { ticket: string; title: string } | null => {
  const found = ticket ? projects.find((project) => project.ticket !== ticket && project.tickets.some((entry) => entry.id === ticket)) : undefined
  return found ? { ticket: found.ticket, title: found.title } : null
}
