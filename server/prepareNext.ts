import type { Policy } from '../src/factory/autopilot.ts'
import { AUTOPILOT_RUN } from '../src/factory/autopilotRecord.ts'
import type { Candidate } from '../src/factory/autopilotWork.ts'
import { prepareCandidates, prepareKey } from '../src/factory/prepareReview.ts'
import { type HubProject, treeRows } from '../src/hub/hub.ts'
import type { PreReviewFact } from '../src/factory/inboxTypes.ts'
import type { PrRef } from '../src/lib/prRef.ts'
import { currentRun, type RunView, runningKeys } from './claude.ts'
import { events } from './events.ts'
import { loadHub } from './hub.ts'

interface Hooks {
  prepare: (ref: PrRef, sha: string, stackedBranches: string[]) => Promise<RunView | null>
  gates: (projects: readonly HubProject[], viewer: string) => Promise<Record<string, PreReviewFact>>
}
let hooks: Hooks | null = null
/** Given by server/api.ts: importing them here would close a circle. */
export const prepareWith = (given: Hooks): void => {
  hooks = given
}

// What could not start is not asked every minute: each try reads GitHub and the machine.
const AGAIN_MS = 30 * 60_000
const waits = new Map<string, number>()

const runKeyOf = (pr: { repo: string; number: number }) => `${pr.repo}#${pr.number}`.toLowerCase()

export const preparesOf = async (project: string, policy: Policy): Promise<Candidate[]> => {
  if (!policy.on || policy.levels.prepare !== 'self' || !hooks) return []
  const hub = await loadHub(false)
  const found = hub.projects.find((candidate) => candidate.ticket === project)
  if (!found || found.error) return []
  const gates = await hooks.gates([found], hub.viewer)
  const tried = new Set((await events.all()).flatMap((event) => (event.type === AUTOPILOT_RUN && typeof event.data?.key === 'string' && event.data.key.startsWith('prepare:') ? [event.data.key] : [])))
  for (const [key, until] of waits) if (until > Date.now()) tried.add(key)
  return prepareCandidates(found, { viewer: hub.viewer, gates, tried, isBusy: (pr) => currentRun(runKeyOf(pr))?.status === 'running', running: runningKeys('order').length })
}

const builtOn = (project: HubProject | undefined, repo: string, number: number): string[] => {
  const rows = treeRows((project?.prs ?? []).filter((pr) => pr.repo === repo && pr.state === 'open'))
  const at = rows.findIndex(({ pr }) => pr.number === number)
  if (at < 0) return []
  const end = rows.findIndex(({ depth }, position) => position > at && depth <= rows[at].depth)
  return rows.slice(at + 1, end < 0 ? undefined : end).map(({ pr }) => pr.headRef)
}

/** The key of the run it started. Null: Claude gets its session there first, and the next look goes on. */
export const prepareNow = async ({ repo, number, sha }: { repo: string; number: number; sha: string }): Promise<string | null> => {
  if (!hooks) throw new Error('not ready')
  const [owner, name] = repo.split('/')
  try {
    const project = (await loadHub(false)).projects.find((candidate) => candidate.prs.some((pr) => pr.repo === repo && pr.number === number))
    const run = await hooks.prepare({ owner, repo: name, number }, sha, builtOn(project, repo, number))
    return run ? runKeyOf({ repo, number }) : null
  } catch (error) {
    waits.set(prepareKey({ repo, number, headSha: sha }), Date.now() + AGAIN_MS)
    throw error
  }
}
