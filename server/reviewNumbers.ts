import path from 'node:path'
import { events } from './events.ts'
import { loadHub } from './hub.ts'
import { correctionsOf, loadPrForSteps, prKeyOf } from './reviewSteps.ts'
import { readSkipReview } from './skipReview.ts'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { registerTimer } from './timers.ts'
import { auditCount } from '../src/factory/review/foldAudit.ts'
import { countMerged, type MergedPr, readShareOf, reviewNumbers, WEEK_MS, WEEKS_BACK } from '../src/factory/review/reviewNumbers.ts'
import { stepKey } from '../src/factory/review/steps.ts'
import type { HubPr } from '../src/hub/hub.ts'
import { parsePatch } from '../src/lib/diff.ts'
import { autoViewed } from '../src/lib/imports.ts'
import type { PrRef } from '../src/lib/prRef.ts'
import type { ReviewState } from '../src/review/types.ts'

const FILE = path.join(DATA_DIR, 'review-weeks.json')
const EVERY_MS = 30 * 60_000
const LOOK_BACK_MS = (WEEKS_BACK + 1) * WEEK_MS
const KEEP_MS = 90 * 24 * 60 * 60_000
const AT_ONCE = 12

const read = async (): Promise<MergedPr[]> => ((await readJson(FILE)) as { merged?: MergedPr[] } | null)?.merged ?? []

const countPr = async (pr: HubPr): Promise<MergedPr> => {
  const ref: PrRef = { owner: pr.repo.split('/')[0], repo: pr.repo.split('/')[1], number: pr.number }
  const [loaded, review, corrections, skip] = await Promise.all([loadPrForSteps(ref), readJson(path.join(DATA_DIR, `${ref.owner}__${ref.repo}__${ref.number}.review.json`)) as Promise<Partial<ReviewState> | null>, correctionsOf(ref), readSkipReview()])
  // Lines a skip rule marked are nothing you read.
  const skipped = autoViewed(loaded.files, {}, skip)
  const read = new Map(Object.entries(loaded.viewed ?? {}).map(([file, keys]) => [file, new Set(keys.filter((key) => !skipped[file]?.includes(key)))]))
  return countMerged({
    pr: prKeyOf(ref),
    mergedAt: pr.mergedAt ?? new Date().toISOString(),
    diffs: new Map(loaded.files.map((file) => [file.path, parsePatch(file.patch ?? '')])),
    cycles: review?.cycles ?? [],
    isLogic: (step) => corrections[stepKey(step)] !== undefined,
    isRead: (file, key) => read.get(file)?.has(key) === true,
    bug: pr.bug ? (pr.tickets[0] ?? prKeyOf(ref)) : null,
  })
}

const count = async (): Promise<void> => {
  const hub = await loadHub(false)
  const known = await read()
  const have = new Set(known.map((entry) => entry.pr))
  const due = new Map(
    hub.projects
      .flatMap((project) => project.prs)
      .filter((pr) => pr.state === 'merged' && pr.mergedAt && pr.author === hub.viewer && Date.now() - Date.parse(pr.mergedAt) < LOOK_BACK_MS && !have.has(`${pr.repo}#${pr.number}`.toLowerCase()))
      .map((pr) => [`${pr.repo}#${pr.number}`.toLowerCase(), pr]),
  )
  // The newest first: this week is what you look at. The rest follows with the next ticks.
  const next = [...due.values()].sort((left, right) => (right.mergedAt ?? '').localeCompare(left.mergedAt ?? '')).slice(0, AT_ONCE)
  const added: MergedPr[] = []
  for (const pr of next) {
    const counted = await countPr(pr).catch((error: unknown) => void console.error(`[pr-review] the read lines of ${pr.repo}#${pr.number} could not be counted`, error))
    if (counted) added.push(counted)
  }
  if (added.length === 0) return
  await writeJson(FILE, { merged: [...known, ...added].filter((entry) => Date.now() - Date.parse(entry.mergedAt) < KEEP_MS) })
}
registerTimer({ name: 'review-numbers', label: 'How much you read', everyMs: EVERY_MS, safety: 'outward', run: count })

const audits = async (back: number) => {
  const now = Date.now()
  return auditCount(await events.all(), new Date(now - (back + 1) * WEEK_MS).toISOString(), new Date(now - back * WEEK_MS + 1).toISOString())
}

export const reviewNumbersRoute = async (method: string): Promise<unknown> => {
  if (method !== 'GET') throw new HttpError(404, 'Unknown review numbers route')
  const weeks = await Promise.all(Array.from({ length: WEEKS_BACK }, (_, at) => audits(at + 1)))
  return { ...reviewNumbers(await read(), Date.now()), foldAudit: { ...(await audits(0)), lastWeeks: weeks } }
}

/** Adds how much you read and the fold checks to the measures of the week. */
export const withReviewNumbers = async (measures: unknown): Promise<unknown> => {
  const { thisWeek, lastWeek, ...rest } = measures as { thisWeek: object; lastWeek: object }
  const share = readShareOf(reviewNumbers(await read(), Date.now()))
  const [now, before] = [await audits(0), await audits(1)]
  return { ...rest, thisWeek: { ...thisWeek, ...(share ? { read: share } : {}), foldAudit: now }, lastWeek: { ...lastWeek, foldAudit: before } }
}
