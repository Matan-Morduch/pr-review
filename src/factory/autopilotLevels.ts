import { type ActionId, type ActionRow, ACTIONS, type Level, type Levels, newLevels, type Policy } from './autopilot'
import type { PolicyDraft } from './autopilotDraft'

export type LevelId = 'off' | 'ask' | 'recommended' | 'custom'

export const LEVELS: { id: LevelId; name: string; text: string }[] = [
  { id: 'off', name: 'Off', text: 'Claude works only when you start it.' },
  { id: 'ask', name: 'Ask me first', text: 'Reads and prepares reviews by itself. Asks before everything else.' },
  { id: 'recommended', name: 'Recommended', text: 'Reads and checks by itself. Asks before it writes tickets, messages or code.' },
  { id: 'custom', name: 'Custom', text: 'Choose for each action.' },
]

const NAME = new Map(LEVELS.map(({ id, name }) => [id, name]))
export const levelName = (id: LevelId): string => NAME.get(id) as string

export const recommendedLevels = newLevels

// Looking for work, and the two follow-ups of something you clicked, have no question to ask.
export const askLevels = (): Levels => Object.fromEntries(ACTIONS.map((row) => [row.id, row.chain || !row.levels.includes('ask') ? row.start : 'ask'])) as Levels

const same = (one: Levels, other: Levels) => ACTIONS.every(({ id }) => one[id] === other[id])

export const levelOf = ({ on, levels }: Policy): LevelId => (!on ? 'off' : same(levels, askLevels()) ? 'ask' : same(levels, recommendedLevels()) ? 'recommended' : 'custom')

export const countsText = (levels: Levels): string => {
  const count = (level: Level) => ACTIONS.filter((row) => !row.chain && levels[row.id] === level).length
  return `${count('self')} by itself, ${count('ask')} ask`
}

export const autopilotName = (policy: Policy): string => {
  const level = levelOf(policy)
  return level === 'custom' ? `${levelName(level)}, ${countsText(policy.levels)}` : levelName(level)
}

// Merging is never a choice. The two follow-ups are listed only when one was changed, so that it can be changed back.
export const rowsShown = (...tables: Levels[]): ActionRow[] => ACTIONS.filter((row) => row.id !== 'merge' && (!row.chain || tables.some((levels) => levels[row.id] !== row.start)))

export interface ChosenPolicy extends Policy {
  // Missing on the choice for all projects itself.
  follows?: boolean
  // The last Custom table, from before a level replaced it.
  kept?: Levels
}

export const choiceDraft = (choice: LevelId, saved: ChosenPolicy): PolicyDraft => {
  const own = saved.follows === undefined ? {} : { follows: false }
  if (choice === 'off') return { ...own, on: false }
  if (choice !== 'custom') return { ...own, on: true, levels: choice === 'ask' ? askLevels() : recommendedLevels() }
  const back = levelOf({ on: true, levels: saved.levels }) === 'custom' ? undefined : saved.kept
  return { ...own, on: true, custom: true, ...(back ? { levels: back } : {}) }
}

type Rows = Partial<Record<ActionId, unknown>>

// The mark alone is not enough: the table and the switch can be changed on other pages too, and then it is the project's own choice.
export const matchesAll = (table: Policy & { dropped?: Rows }, all: Policy): boolean => table.on === all.on && ACTIONS.every(({ id }) => table.levels[id] === all.levels[id] || table.dropped?.[id] !== undefined)

export const tableOfFollower = ({ levels, dropped }: { levels: Levels; dropped?: Rows }, before: Levels, after: Levels): Levels =>
  Object.fromEntries(ACTIONS.map(({ id }) => [id, dropped?.[id] !== undefined && before[id] === after[id] ? levels[id] : after[id]])) as Levels

// The header has room for one word; the counts of a Custom table are in the tooltip.
export const chipLabel = (policy: Policy, paused: boolean): { text: string; tip: string } => {
  const name = autopilotName(policy)
  return { text: `Autopilot · ${paused ? 'paused' : levelName(levelOf(policy))}`, tip: `Autopilot: ${paused ? `paused (${name})` : name}` }
}
