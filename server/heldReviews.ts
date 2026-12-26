import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { endOf } from '../src/factory/prOver.ts'
import type { PrRef } from '../src/lib/prRef.ts'
import type { AfterReview } from '../src/review/afterReview.ts'
import { mapOpenCycle } from '../src/review/afterReview.ts'
import { type CheckoutFound, checkoutVerdict } from '../src/review/ownChanges.ts'
import { reviewRequestPrompt, waitingReview } from '../src/review/sendReview.ts'
import { emptyReview, type ReviewState } from '../src/review/types.ts'
import type { RunRequest, RunView } from './claude.ts'
import { events } from './events.ts'
import { DATA_DIR, readJson, writeJson } from './store.ts'

export const HELD_CHECK_MS = 2 * 60_000
// Claude can see a busy checkout that the quick look does not. Each try is a whole run, so the next one waits longer.
const AFTER_CLAUDE_MS = 30 * 60_000

export interface HeldDeps {
  reviewFile: string
  label: string
  isBusy: () => boolean
  serialized: <T>(key: string, work: () => Promise<T>) => Promise<T>
  worktreeState: (worktree: string) => Promise<CheckoutFound>
  loadPr: () => Promise<{ title: string; state: string; baseRef: string; headRef: string; headSha: string }>
  readRules: () => Promise<string>
  startReview: (request: RunRequest, after: AfterReview) => RunView
  note: (text: string) => void
  now: () => string
}

const stored = async (file: string): Promise<ReviewState> => ({ ...emptyReview(), ...((await readJson(file)) as Partial<ReviewState> | null) })

export const retryHeldReview = async (deps: HeldDeps): Promise<string> => {
  const before = await stored(deps.reviewFile)
  const waiting = waitingReview(before)
  if (!waiting || !before.target) return 'nothing waits'
  if (deps.isBusy()) return 'Claude is busy on this PR'
  if (waiting.hold.by === 'claude' && Date.parse(deps.now()) - Date.parse(waiting.hold.since) < AFTER_CLAUDE_MS) return 'a moment ago somebody worked in the folder of this PR'
  const { target } = before
  const pr = await deps.loadPr()
  const change = (apply: (state: ReviewState) => ReviewState | null) =>
    deps.serialized(deps.reviewFile, async () => {
      const current = await stored(deps.reviewFile)
      const next = waitingReview(current) ? apply(current) : null
      if (next) await writeJson(deps.reviewFile, { ...next, revision: (current.revision ?? 0) + 1 })
      return next !== null
    })
  if (endOf(pr.state)) {
    await change((state) => mapOpenCycle(state, (cycle) => ({ ...cycle, held: null })))
    return `the PR is ${pr.state}`
  }
  const found = checkoutVerdict(before, await deps.worktreeState(target.worktree))
  if (found.busy) {
    const reason = found.reason ?? 'somebody works in the folder of this PR'
    await change((state) => mapOpenCycle(state, (cycle) => ({ ...cycle, held: cycle.held && { ...cycle.held, reason, waitsFor: 'branch', checkedAt: deps.now() } })))
    return `still waiting: ${reason}`
  }
  const rules = await deps.readRules()
  const started = await change((state) => {
    if (deps.isBusy()) return null
    const prompt = reviewRequestPrompt(state, { repo: deps.label.split('#')[0], number: Number(deps.label.split('#')[1]), worktree: target.worktree, ...pr }, rules, found.ownChanges)
    if (!prompt) return null
    const after = { typesFirst: false, stackedBranches: [], ...waiting.after, headSha: pr.headSha }
    deps.startReview({ kind: 'review', prompt, path: target.cwd, sessionId: target.sessionId, resume: target.started }, after)
    return mapOpenCycle(state, (cycle) => ({ ...cycle, sentAt: deps.now(), held: null }))
  })
  if (!started) return 'changed meanwhile'
  const why = found.ownChanges > 0 ? 'the uncommitted changes are its own' : `${waiting.hold.waitsFor === 'session' ? 'the session' : 'the branch'} is free`
  deps.note(`Sent your waiting review of #${deps.label.split('#')[1]}: ${why}`)
  return 'sent'
}

const REVIEW_FILE = /^(.+?)__(.+)__(\d+)\.review\.json$/

export const heldReviewRefs = async (): Promise<PrRef[]> => {
  const names = await readdir(DATA_DIR).catch(() => [] as string[])
  const refs: PrRef[] = []
  for (const name of names) {
    const found = REVIEW_FILE.exec(name)
    if (!found) continue
    const state = await stored(path.join(DATA_DIR, name)).catch(() => null)
    if (state && waitingReview(state)) refs.push({ owner: found[1], repo: found[2], number: Number(found[3]) })
  }
  return refs
}

export const noteHeld = (ref: PrRef) => (text: string) => events.note({ type: 'review.sent', by: 'app', pr: `${ref.owner}/${ref.repo}#${ref.number}`.toLowerCase(), text })
