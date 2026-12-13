import type { Backup } from '../backup'

export interface MovePart {
  id: string
  // The feature, bug or item it belongs to; one row to say yes or no to.
  group: string
  what: string
  branch: string
  from: 'backup' | 'branch' | 'nothing'
  // When the machine was last known to have nothing that is not on GitHub.
  at: string | null
  files: number
  skipped: string[]
}

export interface MoveGroup {
  id: string
  title: string
}

export interface MoveTarget {
  id: string
  name: string
  ready: boolean
  note: string
  best: boolean
}

export interface MoveState {
  to: string
  finished: boolean
  done: number
  total: number
  results: { id: string; what: string; ok: boolean; text: string }[]
}

export interface MovePlan {
  from: { id: string; name: string; down: boolean; since: string | null; detail: string }
  title: string
  targets: MoveTarget[]
  groups: MoveGroup[]
  parts: MovePart[]
  // Sessions in herdr: their files move, they do not.
  sessions: string[]
  // Work that is being done there right now, as far as the app knows.
  running: number
  state: MoveState | null
}

const s = (count: number) => (count === 1 ? '' : 's')

export const partOf = (base: Pick<MovePart, 'id' | 'group' | 'what' | 'branch'>, backup: Backup | null, isPushed: boolean): MovePart =>
  backup?.sha
    ? { ...base, from: 'backup', at: backup.at, files: backup.files, skipped: backup.skipped }
    : { ...base, from: isPushed ? 'branch' : 'nothing', at: backup?.at ?? null, files: 0, skipped: backup?.skipped ?? [] }

export const comesBack = (part: MovePart, clock: (at: string) => string): string => {
  if (part.from === 'nothing') return 'Nothing was pushed or backed up. Claude starts this part again from master.'
  if (part.from === 'backup') return part.files > 0 ? `The branch and ${part.files} unfinished file${s(part.files)}, as of ${clock(part.at ?? '')}` : `The branch with every commit, as of ${clock(part.at ?? '')}`
  return part.at ? `The pushed branch. Everything was on GitHub at ${clock(part.at)}` : 'The pushed branch. There is no backup, so work that was not pushed is not in it'
}

export const staysBehind = (plan: Pick<MovePlan, 'from' | 'parts' | 'sessions'>, clock: (at: string) => string): string[] => {
  const { name } = plan.from
  const backups = plan.parts.flatMap((part) => (part.at ? [part.at] : [])).sort()
  const last = backups[0]
  const without = plan.parts.filter((part) => part.at === null && part.from === 'branch').length
  const kept = [...new Set(plan.parts.flatMap((part) => part.skipped))]
  return [
    plan.parts.length === 0 ? '' : last ? (backups.length > 1 ? `Work newer than the last backups (the oldest is from ${clock(last)}).` : `Work newer than the last backup, from ${clock(last)}.`) : 'Work that was not pushed.',
    last && without > 0 ? `Work that was not pushed of the ${without === 1 ? 'one' : without} without a backup.` : '',
    kept.length > 0 ? `Files the app never copies: ${kept.slice(0, 5).join(', ')}${kept.length > 5 ? ` and ${kept.length - 5} more` : ''}.` : '',
    'The conversations with Claude. It starts with a fresh session and reads the code and your requests again.',
    plan.sessions.length > 0 ? `The herdr session${s(plan.sessions.length)} ${plan.sessions.join(', ')}. The files move; ask the lead to go on with them.` : '',
    `Nothing is deleted on ${name}. When it answers again, its old sessions are stopped so that two never work on one branch.`,
  ].filter(Boolean)
}

export const chosen = (plan: MovePlan, groups: ReadonlySet<string>): MovePlan => ({ ...plan, groups: plan.groups.filter((group) => groups.has(group.id)), parts: plan.parts.filter((part) => groups.has(part.group)) })
