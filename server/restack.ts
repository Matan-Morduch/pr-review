import path from 'node:path'
import { stackPrs, updatePlan } from '../src/factory/itemFeature.ts'
import { sessionRefs } from '../src/factory/stackUpdate.ts'
import type { HubProject } from '../src/hub/hub.ts'
import { restackPrompt } from '../src/hub/prompts.ts'
import { formatPrRef, parsePrRef, type PrRef } from '../src/lib/prRef.ts'
import { emptyReview, type ReviewState } from '../src/review/types.ts'
import { broadcastQueued, currentRun, type RunView, startRun } from './claude.ts'
import { loadHub } from './hub.ts'
import { hostOfPr } from './machines.ts'
import { putQueued, queuedRun } from './runQueue.ts'
import { serialized } from './serialized.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { afterUpdate, updateFollowUp } from './updates.ts'

type Target = NonNullable<ReviewState['target']>
type StartSession = (ref: PrRef, branch: string) => Promise<{ target: Target }>

const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const reviewFile = (ref: PrRef) => path.join(DATA_DIR, `${ref.owner}__${ref.repo}__${ref.number}.review.json`)
const keyOf = (ref: PrRef) => formatPrRef(ref).toLowerCase()
const storedTarget = async (ref: PrRef): Promise<Target | null> => ((await readJson(reviewFile(ref))) as Partial<ReviewState> | null)?.target ?? null

let startSession: StartSession = () => Promise.reject(new Error('not ready'))
export const startSessionWith = (start: StartSession): void => {
  startSession = start
}

// The next run in this session resumes it, as after a session the page started.
const keepTarget = (ref: PrRef, target: Target): Promise<Target> =>
  serialized(reviewFile(ref), async () => {
    const before = { ...emptyReview(), ...((await readJson(reviewFile(ref))) as Partial<ReviewState> | null) }
    if (before.target) return before.target
    await writeJson(reviewFile(ref), { ...before, target: { ...target, started: true }, revision: (before.revision ?? 0) + 1 })
    return target
  })

export const planOfProject = (project: HubProject) => {
  const steps = updatePlan(stackPrs(project))
  const repo = steps[0]?.onto.repo
  return steps.filter((step) => step.pr.repo === repo)
}

// A merged parent's session may be busy or gone: the PRs that move come first, and one of them gets a session of its own when none has one.
const sessionFor = async (steps: ReturnType<typeof planOfProject>): Promise<{ ref: PrRef; target: Target }> => {
  for (const name of sessionRefs(steps)) {
    const ref = parsePrRef(name, REPO)
    const target = ref ? await storedTarget(ref) : null
    if (ref && target) return { ref, target }
  }
  const pr = steps[0].pr
  const ref = parsePrRef(`${pr.repo}#${pr.number}`, REPO)
  if (!ref) throw new HttpError(400, `#${pr.number} has no usable name`)
  const { target } = await startSession(ref, pr.headRef)
  return { ref, target: { ...(await keepTarget(ref, target)), started: target.started } }
}

export const startStackUpdate = async (ticket: string): Promise<{ ref: string; run?: RunView; queued?: true }> => {
  const project = (await loadHub(true)).projects.find((candidate) => candidate.ticket === ticket)
  if (!project) throw new HttpError(404, `${ticket} is not one of your projects`)
  const steps = planOfProject(project)
  if (steps.length === 0) throw new HttpError(409, 'Nothing to update: every pull request already follows the one before it')
  const { ref, target } = await sessionFor(steps)
  const key = keyOf(ref)
  const request = { kind: 'restack', prompt: restackPrompt(steps[0].onto.repo, steps), path: target.cwd, sessionId: target.sessionId, resume: target.started, host: hostOfPr(ref) }
  const busy = currentRun(key)
  if (busy?.status === 'running') {
    if (queuedRun(key)?.request.kind !== 'restack') putQueued(key, { ref: formatPrRef(ref), request, queuedAt: new Date().toISOString(), waitingOnRunId: busy.id, waitingOnKind: busy.kind })
    broadcastQueued(key)
    return { ref: formatPrRef(ref), queued: true }
  }
  const followUp = updateFollowUp(ref)
  return { ref: formatPrRef(ref), run: startRun(key, request, afterUpdate(followUp), followUp) }
}

export const restackBusy = (project: HubProject): boolean =>
  sessionRefs(planOfProject(project)).some((name) => {
    const key = name.toLowerCase()
    return (currentRun(key)?.status === 'running' && currentRun(key)?.kind === 'restack') || (queuedRun(key)?.request.kind === 'restack' && !queuedRun(key)?.skipped)
  })
