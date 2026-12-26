import { createHash } from 'node:crypto'
import path from 'node:path'
import { events } from './events.ts'
import { hostOfPr } from './machines.ts'
import { searchNames } from './searchNames.ts'
import { reviewSettings } from './settings.ts'
import { soon } from './soon.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { bump } from './topics.ts'
import { type ChangedFile, type FoldKind, type Proof, proveStep, readPr, type Rename, renameKey } from '../src/factory/mechanical.ts'
import type { FoldedStep } from '../src/factory/review/foldAudit.ts'
import { languageOf } from '../src/factory/review/tokens.ts'
import { type Correction, isFoldCandidate, judgeStep, type StepJudgement, stepKey, type StoppedFolds } from '../src/factory/review/steps.ts'
import type { ReviewSettings } from '../src/factory/reviewSettings.ts'
import { parsePatch } from '../src/lib/diff.ts'
import type { PrRef } from '../src/lib/prRef.ts'
import { prTopic } from '../src/lib/topics.ts'
import type { ReviewState, Section } from '../src/review/types.ts'

export interface LoadedPr {
  pr: { headSha: string; baseRef: string; title?: string; headRef?: string }
  files: { path: string; previousPath: string | null; status: string; patch: string | null }[]
  viewed?: Record<string, string[]>
}

export interface StepDeps {
  loadPr: (ref: PrRef) => Promise<LoadedPr>
  loadSource: (ref: PrRef, file: string, sha: string) => Promise<string>
}

let deps: StepDeps | null = null
export const giveStepDeps = (given: StepDeps): void => void (deps = given)
const needed = (): StepDeps => {
  if (!deps) throw new HttpError(503, 'The app is still starting')
  return deps
}

const FILE = path.join(DATA_DIR, 'step-tags.json')
const PROOFS = path.join(DATA_DIR, 'step-proofs')
const MAX_CORRECTIONS = 400
const TRY_AGAIN_MS = 10 * 60_000
const MAX_FILES = 200
// A large PR needs a request for each file. The page gets the steps at once, all open, and is told when the proofs are there.
const WAIT_FOR_PROOFS_MS = 700

export interface StepTagStore {
  corrections: Record<string, Record<string, Correction>>
  stopped: StoppedFolds
}

const read = async (): Promise<StepTagStore> => {
  const stored = (await readJson(FILE)) as Partial<StepTagStore> | null
  return { corrections: stored?.corrections ?? {}, stopped: stored?.stopped ?? {} }
}

let writing: Promise<unknown> = Promise.resolve()
const change = (apply: (store: StepTagStore) => StepTagStore): Promise<StepTagStore> => {
  const next = writing.then(async () => {
    const after = apply(await read())
    await writeJson(FILE, after)
    return after
  })
  writing = next.catch(() => undefined)
  return next
}

export const prKeyOf = (ref: PrRef) => `${ref.owner}/${ref.repo}#${ref.number}`.toLowerCase()
const fileName = (ref: PrRef) => `${ref.owner}__${ref.repo}__${ref.number}`
const readReview = async (ref: PrRef) => (await readJson(path.join(DATA_DIR, `${fileName(ref)}.review.json`))) as Partial<ReviewState> | null

// The steps you see: those of the open cycle, or of the last one that had an order.
export const stepsOf = (state: Partial<ReviewState> | null): Section[] => state?.cycles?.findLast((cycle) => Array.isArray(cycle.sections) && cycle.sections.length > 0)?.sections ?? []

interface StoredProofs {
  headSha: string
  order: string
  at: string
  waits: boolean
  proofs: Record<string, Proof>
  previousPaths?: Record<string, string>
  shown?: Record<string, FoldedStep['files']>
}

const MAX_SHOWN = 400
// What a folded step changed, kept for the daily check: the PR may have moved on or merged by then.
const shownOf = (step: Section, pr: ReturnType<typeof readPr>): FoldedStep['files'] => {
  let left = MAX_SHOWN
  return Object.entries(step.keys).flatMap(([file, keys]) => {
    const own = new Set(keys)
    const lines = (pr.get(file)?.diff.lines ?? []).filter((line) => own.has(line.key)).slice(0, left).map((line) => ({ kind: line.kind, no: line.newNo ?? line.oldNo, text: line.text.slice(0, 400) }))
    left -= lines.length
    return lines.length > 0 ? [{ path: file, lines }] : []
  })
}

const orderHash = (steps: readonly Section[]) => createHash('sha256').update(JSON.stringify(steps.map((step) => [step.id, step.tag ?? null, step.keys]))).digest('hex').slice(0, 24)

const sourcesOf = async (ref: PrRef, loaded: LoadedPr): Promise<ChangedFile[]> => {
  const { loadSource } = needed()
  const changed = loaded.files.map((file): ChangedFile => ({ path: file.path, previousPath: file.previousPath, status: file.status, diff: parsePatch(file.patch ?? ''), source: file.status === 'removed' ? '' : null }))
  const wanted = changed.filter((file) => file.source === null && (languageOf(file.path) !== null || /\.(pb|gen|generated)\./.test(file.path)))
  if (wanted.length > MAX_FILES) return changed
  const queue = [...wanted]
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) file.source = await loadSource(ref, file.path, loaded.pr.headSha).catch(() => null)
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  return changed
}

const prove = async (ref: PrRef, steps: readonly Section[], settings: ReviewSettings, corrections: Readonly<Record<string, Correction>>, worktree: string | null): Promise<StoredProofs | null> => {
  const candidates = steps.filter((step) => isFoldCandidate(step, settings, corrections))
  const order = orderHash(steps)
  const at = new Date().toISOString()
  if (candidates.length === 0) return null
  const loaded = await needed().loadPr(ref)
  const pr = readPr(await sourcesOf(ref, loaded))
  const first = new Map(candidates.map((step) => [step.id, proveStep(step.keys, pr)]))
  const needs = new Map<string, Rename>([...first.values()].flatMap((proof) => (proof.proven ? [] : (proof.needs ?? []))).map((rename) => [renameKey(rename), rename]))
  const names = needs.size === 0 || !worktree ? {} : await searchNames({ path: worktree, base: loaded.pr.baseRef, head: loaded.pr.headSha }, [...needs.values()], hostOfPr(ref)).catch(() => ({}))
  const proofs = Object.fromEntries(candidates.map((step) => [step.id, needs.size === 0 ? (first.get(step.id) as Proof) : proveStep(step.keys, pr, { names })]))
  const shown = Object.fromEntries(candidates.flatMap((step) => (proofs[step.id].proven ? [[step.id, shownOf(step, pr)]] : [])))
  return { headSha: loaded.pr.headSha, order, at, shown, waits: Object.values(proofs).some((proof) => !proof.proven && proof.needs !== undefined), proofs, previousPaths: Object.fromEntries(loaded.files.flatMap((file) => (file.previousPath ? [[file.path, file.previousPath]] : []))) }
}

const proving = new Map<string, Promise<StoredProofs | null>>()

const proofsFor = async (ref: PrRef, headSha: string, steps: readonly Section[], settings: ReviewSettings, corrections: Readonly<Record<string, Correction>>, worktree: string | null): Promise<StoredProofs | null> => {
  const file = path.join(PROOFS, `${fileName(ref)}.json`)
  const stored = (await readJson(file).catch(() => null)) as StoredProofs | null
  const isRecent = stored !== null && Date.now() - Date.parse(stored.at) < TRY_AGAIN_MS
  const fresh = stored && (stored.headSha === headSha || isRecent) && stored.order === orderHash(steps) && steps.filter((step) => isFoldCandidate(step, settings, corrections)).every((step) => stored.proofs[step.id])
  if (fresh && (!stored.waits || isRecent)) return stored
  const key = prKeyOf(ref)
  const running =
    proving.get(key) ??
    prove(ref, steps, settings, corrections, worktree)
      .then(async (found) => {
        if (found) await writeJson(file, found)
        return found
      })
      .finally(() => proving.delete(key))
  proving.set(key, running)
  return running
}

export interface StepsAnswer {
  order: string
  headSha: string
  steps: StepJudgement[]
  stopped: StoppedFolds
}

let tellFolded: (steps: FoldedStep[]) => Promise<unknown> = async () => undefined
export const onStepsFolded = (tell: (steps: FoldedStep[]) => Promise<unknown>): void => void (tellFolded = tell)

const provenSteps = (...[ref, ...rest]: Parameters<typeof proofsFor>): Promise<StoredProofs | null> =>
  proofsFor(ref, ...rest).catch((error: unknown) => {
    console.error(`[pr-review] ${prKeyOf(ref)}: its steps could not be checked`, error)
    return null
  })

export const judgeSteps = async (ref: PrRef, forPage = false): Promise<StepsAnswer> => {
  const [review, settings, store] = await Promise.all([readReview(ref), reviewSettings(), read()])
  const steps = stepsOf(review)
  const headSha = review?.cycles?.findLast((cycle) => cycle.sections === steps)?.headSha ?? ''
  const corrections = store.corrections[prKeyOf(ref)] ?? {}
  const proving = steps.some((step) => isFoldCandidate(step, settings, corrections)) ? provenSteps(ref, headSha, steps, settings, corrections, review?.target?.worktree ?? null) : Promise.resolve(null)
  const proofs = await (forPage ? soon(proving, () => changed(ref), WAIT_FOR_PROOFS_MS) : proving)
  // The order is of another commit than the proof when somebody pushed: nothing folds until the new lines are placed.
  const usable = proofs && proofs.headSha === headSha ? proofs.proofs : {}
  const answer: StepsAnswer = { order: orderHash(steps), headSha, stopped: store.stopped, steps: steps.map((step) => judgeStep({ step, proof: usable[step.id] ?? null, settings, corrections, stopped: store.stopped, previousPaths: proofs?.previousPaths })) }
  const folded = answer.steps.flatMap((judgement, at): FoldedStep[] => (judgement.folded && judgement.fold ? [{ pr: prKeyOf(ref), key: stepKey(steps[at]), title: steps[at].title, kind: judgement.fold, note: judgement.note ?? '', files: proofs?.shown?.[judgement.id] ?? [] }] : []))
  if (folded.length > 0) void tellFolded(folded).catch((error: unknown) => console.error('[pr-review] folded steps could not be kept for the daily check', error))
  return answer
}

const changed = (ref: PrRef) => bump(prTopic({ repo: `${ref.owner}/${ref.repo}`, number: ref.number }))

export const correctStep = async (ref: PrRef, step: string, correction: Omit<Correction, 'at'> | null): Promise<void> => {
  const key = prKeyOf(ref)
  await change((store) => {
    const { [step]: _before, ...rest } = store.corrections[key] ?? {}
    const { [key]: _pr, ...others } = store.corrections
    const mine = correction ? { ...rest, [step]: { ...correction, at: new Date().toISOString() } } : rest
    const all = [...Object.entries(others), [key, mine] as const].filter(([, entries]) => Object.keys(entries).length > 0)
    return { ...store, corrections: Object.fromEntries(all.slice(-MAX_CORRECTIONS)) }
  })
  changed(ref)
}

export const sayLogic = async (ref: PrRef, body: Record<string, unknown>): Promise<StepsAnswer> => {
  const step = stepsOf(await readReview(ref)).find((candidate) => candidate.id === body.step)
  if (!step || !step.tag) throw new HttpError(404, 'That step is gone: the review was prepared again. Reload the page.')
  const { tag } = step
  const key = prKeyOf(ref)
  const isLogic = body.on !== false
  await correctStep(ref, stepKey(step), isLogic ? { title: step.title, path: Object.keys(step.keys).sort()[0] ?? '', was: tag } : null)
  events.note({ type: isLogic ? 'step.logic' : 'step.tag-back', pr: key, text: isLogic ? `You said "${step.title}" is logic, Claude called it ${tag}` : `"${step.title}" has Claude's tag again`, data: { step: step.title, was: tag } })
  return judgeSteps(ref, true)
}

export const loadPrForSteps = (ref: PrRef): Promise<LoadedPr> => needed().loadPr(ref)
export const correctionsOf = async (ref: PrRef): Promise<Record<string, Correction>> => (await read()).corrections[prKeyOf(ref)] ?? {}
export const listedCorrections = async (): Promise<(Correction & { key: string })[]> => Object.entries((await read()).corrections).flatMap(([pr, entries]) => Object.entries(entries).map(([step, correction]) => ({ ...correction, key: `${pr}|${step}` })))

export const stopFold = (kind: FoldKind, because: { pr: string; step: string }): Promise<StepTagStore> => change((store) => ({ ...store, stopped: { ...store.stopped, [kind]: { at: new Date().toISOString(), ...because } } }))
export const startFold = (kind: FoldKind): Promise<StepTagStore> => change((store) => ({ ...store, stopped: Object.fromEntries(Object.entries(store.stopped).filter(([stopped]) => stopped !== kind)) }))
export const stoppedFolds = async (): Promise<StoppedFolds> => (await read()).stopped

const KINDS: FoldKind[] = ['rename', 'move', 'generated']

export const reviewStepsRoute = async (method: string, url: URL, body: () => Promise<Record<string, unknown>>, refOf: (url: URL) => PrRef): Promise<unknown> => {
  if (url.pathname === '/review-steps' && method === 'GET') return judgeSteps(refOf(url), true)
  if (url.pathname === '/review-steps/logic' && method === 'POST') return sayLogic(refOf(url), await body())
  if (url.pathname === '/review-steps/folds' && method === 'GET') return { stopped: await stoppedFolds() }
  if (url.pathname === '/review-steps/folds' && method === 'POST') {
    const kind = KINDS.find((candidate) => candidate === url.searchParams.get('on'))
    await body()
    if (!kind) throw new HttpError(400, 'Which kind of fold?')
    await startFold(kind)
    events.note({ type: 'fold.on', text: `Folding a proven ${kind} is on again`, data: { kind } })
    return { stopped: await stoppedFolds() }
  }
  throw new HttpError(404, 'Unknown review steps route')
}
