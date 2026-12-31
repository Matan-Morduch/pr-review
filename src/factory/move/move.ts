export interface MovePart {
  id: string
  // The feature, bug or item it belongs to; one row to say yes or no to.
  group: string
  what: string
  branch: string
  // Null: GitHub could not be asked. That is not the same as nothing.
  isPushed: boolean | null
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

export const isSession = (part: Pick<MovePart, 'id'>): boolean => part.id.startsWith('session:')

// Nothing is pushed before it is finished, so a move takes what is on GitHub and the rest is done again.
export const comesBack = (part: MovePart): string => {
  if (part.isPushed === null) return 'GitHub could not be asked what was pushed. Nothing is moved until it answers.'
  if (part.isPushed) return 'The branch as it is on GitHub. Claude does again what was not pushed.'
  return isSession(part) ? 'Nothing was pushed. Ask Claude to build this part again.' : 'Nothing was pushed. Claude does this part again, starting from master.'
}

export const staysBehind = (plan: Pick<MovePlan, 'from' | 'parts' | 'sessions'>): string[] => {
  const { name } = plan.from
  return [
    plan.parts.length === 0 ? '' : `Everything that was not pushed to GitHub. Claude does it again on the new machine. If you want to keep it, wait until ${name} is back.`,
    'The conversations with Claude. Claude starts a new one and reads the code and your requests again.',
    plan.sessions.length > 0 ? `The conversation${s(plan.sessions.length)} where Claude builds ${plan.sessions.join(', ')}. Only what was pushed moves; ask Claude to go on with it.` : '',
    `Nothing is deleted on ${name}. When it answers again, the app stops Claude there, so that two never work on one branch.`,
  ].filter(Boolean)
}

export const chosen = (plan: MovePlan, groups: ReadonlySet<string>): MovePlan => ({ ...plan, groups: plan.groups.filter((group) => groups.has(group.id)), parts: plan.parts.filter((part) => groups.has(part.group)) })
