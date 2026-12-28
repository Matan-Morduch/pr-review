// The team's Claude skills come as plugins from a shared list. Claude looks for new versions only when a session starts,
// so a machine that works alone, or a session that stays open for days, falls behind. The app looks every hour.

export const TEAM_LIST = 'dev-claude-plugins'
export const LOOK_EVERY_MS = 60 * 60_000

export type Versions = Record<string, string>

export interface SkillChange {
  id: string
  from: string
  to: string
  at: string
}

export interface MachineSkills {
  // The last look that reached the machine and its lists.
  checkedAt: string | null
  versions: Versions
  // What the last update changed, kept until the next one.
  changes: SkillChange[]
  // Why the last look did not work.
  problem: string | null
  // It did not answer: asleep or away. It is asked again with every tick, so it catches up soon after it wakes.
  away: boolean
  triedAt: string
}

export interface LookAnswer {
  before: Versions
  after: Versions
  problem: string | null
}

export const isDue = (known: MachineSkills | undefined, now: number): boolean => !known || known.away || now - Date.parse(known.triedAt) >= LOOK_EVERY_MS

export const skillsAfter = (known: MachineSkills | undefined, answer: LookAnswer, at: string): MachineSkills => {
  const changes = Object.entries(answer.after).flatMap(([id, to]) => (answer.before[id] !== undefined && answer.before[id] !== to ? [{ id, from: answer.before[id], to, at }] : []))
  return { checkedAt: answer.problem ? (known?.checkedAt ?? null) : at, versions: answer.after, changes: changes.length > 0 ? changes : (known?.changes ?? []), problem: answer.problem, away: false, triedAt: at }
}

export const awayAfter = (known: MachineSkills | undefined, problem: string, at: string): MachineSkills => ({ checkedAt: known?.checkedAt ?? null, versions: known?.versions ?? {}, changes: known?.changes ?? [], problem, away: true, triedAt: at })

export const skillName = (id: string): string => id.split('@')[0]

export type SkillsState = 'newest' | 'none' | 'away' | 'failed' | 'unknown'

export const stateOfSkills = (known: MachineSkills | undefined): SkillsState => {
  if (!known) return 'unknown'
  if (known.away) return 'away'
  if (known.problem) return 'failed'
  return Object.keys(known.versions).length === 0 ? 'none' : 'newest'
}
