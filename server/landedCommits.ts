import { readJson, writeJson } from './store.ts'
import type { PrStatus } from '../src/hub/hub.ts'

const MAX_AT_ONCE = 2
// You are done reading these. The merge queue also needs their session for itself.
const READ: ReadonlySet<PrStatus> = new Set(['approved', 'queued'])

export interface LandedPr {
  key: string
  project: string
  headSha: string
  status: PrStatus
}

export interface LandedDeps {
  file: string
  /** Autopilot is paused, or today's runs or budget are used up. */
  isStopped: () => Promise<boolean>
  /** Null: some project could not be read, so the first look would miss its PRs. */
  openPrs: () => Promise<LandedPr[] | null>
  hasNewLines: (pr: LandedPr) => Promise<boolean>
  running: () => number
  place: (pr: LandedPr) => Promise<string>
  started: (pr: LandedPr) => Promise<unknown>
}

// The commit of each PR that had its one try by itself. Opening the page tries again.
type Heads = Record<string, string>

export const placeLandedCommits = async (deps: LandedDeps): Promise<void> => {
  if (await deps.isStopped()) return
  const prs = await deps.openPrs()
  if (!prs) return
  const before = ((await readJson(deps.file)) as { heads?: Heads } | null)?.heads
  const save = (heads: Heads) => writeJson(deps.file, { heads })
  // The first look ever: commits that landed before it wait until you open the PR, or all of them would start at once.
  if (!before) return save(Object.fromEntries(prs.map((pr) => [pr.key, pr.headSha])))
  const heads = Object.fromEntries(Object.entries(before).filter(([key]) => prs.some((pr) => pr.key === key)))
  for (const pr of prs) {
    if (READ.has(pr.status) || heads[pr.key] === pr.headSha || !(await deps.hasNewLines(pr).catch(() => false))) continue
    if (deps.running() >= MAX_AT_ONCE) break
    const outcome = await deps.place(pr).catch((error: unknown) => `failed: ${error instanceof Error ? error.message : String(error)}`)
    console.log(`[pr-review] ${pr.key} new commits: ${outcome}`)
    if (outcome !== 'started') continue
    heads[pr.key] = pr.headSha
    await save(heads)
    await deps.started(pr)
  }
}
