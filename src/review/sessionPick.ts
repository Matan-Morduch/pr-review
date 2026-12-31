import type { ReviewTarget } from './types'

interface Seen {
  live?: string[] | null
  worktrees: { path: string; sessions: { id: string; cwd: string }[] }[]
}

export type SessionPick = { use: ReviewTarget } | { ask: string; fresh?: true }

const inside = (folder: string, tree: string) => folder === tree || folder.startsWith(`${tree}/`)

// `fresh`: there is nothing to choose from, so a click on Start may start a new session.
// Two writers in one checkout are not allowed, so anything that is not clearly the one free session of this PR is your choice.
export const pickSession = ({ worktrees, live }: Seen): SessionPick => {
  if (worktrees.length === 0) return { ask: 'This branch has no folder on the machine yet', fresh: true }
  if (worktrees.length > 1) return { ask: `This branch is in ${worktrees.length} folders on the machine` }
  const [tree] = worktrees
  if (live?.some((folder) => inside(folder, tree.path))) return { ask: 'Claude is already running in this PR’s folder, maybe started outside the app' }
  const own = tree.sessions.filter((session) => session.cwd === tree.path)
  if (own.length === 0) return { ask: 'Claude has not worked in this PR’s folder yet', ...(Array.isArray(live) ? { fresh: true as const } : {}) }
  if (own.length > 1) return { ask: `Claude has ${own.length} conversations in this PR’s folder` }
  if (!Array.isArray(live)) return { ask: 'The machine does not say whether Claude is free there' }
  return { use: { cwd: tree.path, worktree: tree.path, sessionId: own[0].id, started: true } }
}
