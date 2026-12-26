import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { parsePatch } from '../src/lib/diff.ts'
import { formatPrRef, parsePrRef } from '../src/lib/prRef.ts'
import { RULE_PARTS, type RulePart } from '../src/review/orderRules.ts'
import { orderTryFrom, type OrderTryStore, orderTryView, type OrderTryView, TRY_KEY_PREFIX } from '../src/review/orderTry.ts'
import { orderPrompt } from '../src/review/prompts.ts'
import { pendingFiles } from '../src/review/sections.ts'
import type { ReviewState } from '../src/review/types.ts'
import { currentRun, startRun } from './claude.ts'
import { hostOfPr } from './machines.ts'
import { rulesText, skillForOrder, typesFirstText } from './orderRules.ts'
import { loadPrForSteps } from './reviewSteps.ts'
import { serialized } from './serialized.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'

// The last try of unsaved ordering rules. It runs in a fork of the PR's Claude session, so neither that session nor the PR's order changes.
const FILE = path.join(DATA_DIR, 'order-try.json')
const REPO = process.env.PR_REVIEW_DEFAULT_REPO ?? 'anchor-g/mono'
const MAX_TEXT = 100_000

const read = async (): Promise<OrderTryStore | null> => orderTryFrom(await readJson(FILE))

const view = async (): Promise<OrderTryView> => {
  const stored = await read()
  const run = stored ? currentRun(stored.key) : null
  return orderTryView(stored, run ? { id: run.id, status: run.status, result: run.result } : null)
}

const keepResult = (runId: string, ok: boolean, text: string) =>
  serialized(FILE, async () => {
    const stored = await read()
    if (stored?.runId === runId) await writeJson(FILE, { ...stored, result: { ok, text: text.slice(-200_000), at: new Date().toISOString() } })
  })

const startTry = async (body: Record<string, unknown>): Promise<OrderTryView> => {
  const ref = parsePrRef(typeof body.pr === 'string' ? body.pr : String(body.pr ?? ''), REPO)
  if (!ref) throw new HttpError(400, 'Give the number of a pull request')
  const part = body.part as RulePart
  if (!RULE_PARTS.includes(part)) throw new HttpError(400, 'Say which rules: rules or typesFirst')
  const text = typeof body.text === 'string' ? body.text : ''
  if (text.trim() === '' || text.length > MAX_TEXT) throw new HttpError(400, 'The rules cannot be empty')
  const label = formatPrRef(ref)
  const key = `${TRY_KEY_PREFIX}${label}`
  if (currentRun(key)?.status === 'running') throw new HttpError(409, 'A try is already running on this pull request')
  const review = (await readJson(path.join(DATA_DIR, `${ref.owner}__${ref.repo}__${ref.number}.review.json`))) as Partial<ReviewState> | null
  const target = review?.target
  if (!target) throw new HttpError(409, `Claude has no folder for #${ref.number} yet. Open the pull request and prepare its review once.`)
  const loaded = await loadPrForSteps(ref)
  const parsed = new Map(loaded.files.map((file) => [file.path, parsePatch(file.patch ?? '')]))
  const viewed = Object.fromEntries(Object.entries(loaded.viewed ?? {}).map(([file, keys]) => [file, new Set(keys)]))
  // Lines not read yet, like a real order; a PR read to the end is ordered whole.
  const left = pendingFiles(parsed, viewed)
  const pending = left.length > 0 ? left : pendingFiles(parsed, {})
  if (pending.length === 0) throw new HttpError(409, `#${ref.number} has no changed lines to order`)
  const skill = await skillForOrder(part === 'rules' ? text : await rulesText())
  const extra = part === 'typesFirst' ? text : body.typesFirst === true ? await typesFirstText() : null
  const cycles = review.cycles ?? []
  const context = { repo: `${ref.owner}/${ref.repo}`, number: ref.number, title: loaded.pr.title ?? '', baseRef: loaded.pr.baseRef, headRef: loaded.pr.headRef ?? '', headSha: loaded.pr.headSha, worktree: target.worktree }
  const prompt = orderPrompt(context, pending, Math.max(cycles.length, 1), skill, extra)
  const run = startRun(key, { kind: 'order', prompt, path: target.cwd, sessionId: randomUUID(), resume: false, ...(target.started ? { forkFrom: target.sessionId } : {}), host: hostOfPr(ref) }, (status, result, finished) => {
    void keepResult(finished.id, status === 'done', result).catch((error: unknown) => console.error('[pr-review] the answer of an order try was not kept', error))
  })
  const current = cycles.at(-1)?.sections?.length ?? null
  await serialized(FILE, () => writeJson(FILE, { pr: label, runId: run.id, key, startedAt: run.startedAt, current } satisfies OrderTryStore))
  return view()
}

export const orderTryRoute = async (method: string, body: () => Promise<Record<string, unknown>>): Promise<unknown> => {
  if (method === 'GET') return view()
  if (method === 'POST') return startTry(await body())
  throw new HttpError(404, 'Unknown order try route')
}
