import { type OpenedSession, sliceSessions } from './sessions.ts'

export interface SessionOwner {
  ticket: string | null
  sessions: readonly OpenedSession[]
  buildMarks: Record<string, { pr?: number | null } | undefined>
}

export interface BuiltOn {
  machine: string
  session: string
  slice: string | null
}

// The machine where a work's session built this PR: a slice marked with its number, or a session on its branch.
export const builtOn = (owners: readonly SessionOwner[], pr: { number: number; branch?: string | null }): BuiltOn | null => {
  const found = owners.flatMap((owner) => {
    const slices = Object.entries(owner.buildMarks).flatMap(([slice, mark]) => (mark?.pr === pr.number ? [slice] : []))
    const bySlice = Object.entries(sliceSessions(slices, owner.sessions, owner.ticket)).map(([slice, session]) => ({ slice: slice as string | null, session }))
    const byBranch = pr.branch ? owner.sessions.filter((session) => !session.error && session.branch === pr.branch).map((session) => ({ slice: null, session })) : []
    return [...bySlice, ...byBranch]
  })
  const latest = found.sort((left, right) => right.session.at.localeCompare(left.session.at))[0]
  return latest ? { machine: latest.session.machine, session: latest.session.name, slice: latest.slice } : null
}

const inBuildCheckout = (worktree: string, session: string) => worktree.replace(/\/+$/, '').endsWith(`/pr-review-work/sessions/${session}`)

// A machine the PR was built on wins over one saved for it, unless the PR's own Claude session already lives somewhere else.
// A session in the build session's own checkout lives on the build machine, whatever an older save says.
export const prMachineOf = (saved: string | null, built: Pick<BuiltOn, 'machine' | 'session'> | null, session: { worktree: string } | null): string | null => {
  if (!session) return built?.machine ?? saved
  return built && inBuildCheckout(session.worktree, built.session) ? built.machine : saved
}

export const ownersFrom = (raw: unknown): SessionOwner | null => {
  if (typeof raw !== 'object' || raw === null) return null
  const item = raw as { ticket?: unknown; sessions?: unknown; buildMarks?: unknown }
  const sessions = Array.isArray(item.sessions)
    ? item.sessions.filter((session): session is OpenedSession => typeof session === 'object' && session !== null && typeof session.name === 'string' && typeof session.machine === 'string' && typeof session.branch === 'string' && typeof session.at === 'string')
    : []
  const buildMarks = typeof item.buildMarks === 'object' && item.buildMarks !== null ? (item.buildMarks as SessionOwner['buildMarks']) : {}
  return { ticket: typeof item.ticket === 'string' ? item.ticket : null, sessions, buildMarks }
}
