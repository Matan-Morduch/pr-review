import type { ReviewTarget } from './types'

interface Steps {
  session: () => ReviewTarget | null
  pick: () => Promise<{ fresh: boolean } | null>
  start: () => Promise<string | null>
  folder: () => Promise<string>
}

// A PR with no session gets one the way a question does; when the app would ask which session, the walkthrough runs on its own in the PR folder.
export const walkthroughFolder = async ({ session, pick, start, folder }: Steps): Promise<string> => {
  const own = session()
  if (own) return own.worktree
  const picked = await pick().catch(() => ({ fresh: false }))
  if (picked?.fresh) {
    const failed = await start()
    if (failed) throw new Error(failed)
  }
  return session()?.worktree ?? folder()
}
