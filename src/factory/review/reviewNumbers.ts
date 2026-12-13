import type { DiffLine, ParsedDiff } from '../../lib/diff'
import { WHOLE_FILE_KEY } from '../../lib/viewed'
import type { ReviewCycle, Section, StepTag } from '../../review/types'
import type { ReadShare } from '../activity/activityView'

export const NO_TAG = 'no tag'
export type CountedTag = StepTag | typeof NO_TAG
export const COUNTED_TAGS: readonly CountedTag[] = ['logic', 'plumbing', 'mechanical', NO_TAG]

interface Share {
  lines: number
  read: number
}

export interface MergedPr {
  pr: string
  mergedAt: string
  tags: Partial<Record<CountedTag, Share>>
  /** Added lines nobody marked as read, as short hashes, to find them again in a later bug fix. */
  unread: { path: string; tag: CountedTag; lines: string[] }[]
  bug: string | null
  removed: { path: string; lines: string[] }[]
}

export interface LaterBug {
  ticket: string
  tag: CountedTag
  pr: string
  at: string
}

const MAX_KEPT_LINES = 4000
const shortHash = (text: string): string => {
  let hash = 2166136261
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 16777619)
  return (hash >>> 0).toString(36)
}
// A brace or a lone return is everywhere, so it says nothing about where a bug came from.
const says = (line: DiffLine) => line.text.trim().length >= 12 && /[\p{L}]{3}/u.test(line.text)
const hashOf = (line: DiffLine) => shortHash(line.text.trim())

export interface MergedInput {
  pr: string
  mergedAt: string
  diffs: ReadonlyMap<string, ParsedDiff>
  cycles: readonly Pick<ReviewCycle, 'sections'>[]
  isLogic: (step: Section) => boolean
  isRead: (path: string, key: string) => boolean
  bug: string | null
}

export const countMerged = ({ pr, mergedAt, diffs, cycles, isLogic, isRead, bug }: MergedInput): MergedPr => {
  const tagOf = new Map<string, CountedTag>()
  // A later order holds only what was left to read, so each line keeps the tag of the last order that had it.
  for (const cycle of cycles) for (const step of cycle.sections ?? []) for (const [path, keys] of Object.entries(step.keys)) for (const key of keys) tagOf.set(`${path}|${key}`, isLogic(step) ? 'logic' : (step.tag ?? NO_TAG))
  const tags: MergedPr['tags'] = {}
  const unread = new Map<string, MergedPr['unread'][number]>()
  const removed: MergedPr['removed'] = []
  let kept = 0
  for (const [path, diff] of diffs) {
    const changed = diff.lines.filter((line) => line.kind !== 'ctx')
    for (const { key, line } of diff.lines.length === 0 ? [{ key: WHOLE_FILE_KEY, line: null }] : changed.map((line) => ({ key: line.key, line }))) {
      const tag = tagOf.get(`${path}|${key}`) ?? NO_TAG
      const share = (tags[tag] ??= { lines: 0, read: 0 })
      share.lines++
      if (isRead(path, key)) share.read++
      else if (line?.kind === 'add' && says(line) && kept < MAX_KEPT_LINES) {
        kept++
        const entry = unread.get(`${path}|${tag}`) ?? { path, tag, lines: [] }
        entry.lines.push(hashOf(line))
        unread.set(`${path}|${tag}`, entry)
      }
    }
    const gone = bug ? changed.filter((line) => line.kind === 'del' && says(line)).map(hashOf) : []
    if (gone.length > 0) removed.push({ path, lines: gone })
  }
  return { pr, mergedAt, tags, unread: [...unread.values()], bug, removed }
}

/** Bug fixes that took out a line of an earlier PR that you had not read. */
export const laterBugs = (merged: readonly MergedPr[]): LaterBug[] => {
  const found = new Map<string, LaterBug>()
  for (const fix of merged) {
    if (!fix.bug || fix.removed.length === 0) continue
    const hits = merged
      .filter((earlier) => earlier !== fix && earlier.mergedAt < fix.mergedAt)
      .flatMap((earlier) =>
        earlier.unread.map((unread) => {
          const gone = new Set(fix.removed.find((entry) => entry.path === unread.path)?.lines)
          return { pr: earlier.pr, tag: unread.tag, count: unread.lines.filter((line) => gone.has(line)).length }
        }),
      )
      .filter((hit) => hit.count > 0)
      .sort((left, right) => right.count - left.count)
    if (hits[0] && !found.has(fix.bug)) found.set(fix.bug, { ticket: fix.bug, tag: hits[0].tag, pr: hits[0].pr, at: fix.mergedAt })
  }
  return [...found.values()]
}

export interface Week {
  from: string
  to: string
  prs: number
  lines: number
  read: number
  percent: number | null
  byTag: (Share & { tag: CountedTag; percent: number })[]
}

const percentOf = ({ lines, read }: Share) => (lines === 0 ? 0 : Math.round((read / lines) * 100))

export const weekOf = (merged: readonly MergedPr[], from: string, to: string): Week => {
  const inside = merged.filter((pr) => pr.mergedAt >= from && pr.mergedAt < to)
  const byTag = COUNTED_TAGS.flatMap((tag) => {
    const share = inside.reduce<Share>((sum, pr) => ({ lines: sum.lines + (pr.tags[tag]?.lines ?? 0), read: sum.read + (pr.tags[tag]?.read ?? 0) }), { lines: 0, read: 0 })
    return share.lines > 0 ? [{ tag, ...share, percent: percentOf(share) }] : []
  })
  const all = byTag.reduce<Share>((sum, share) => ({ lines: sum.lines + share.lines, read: sum.read + share.read }), { lines: 0, read: 0 })
  return { from, to, prs: inside.length, ...all, percent: all.lines > 0 ? percentOf(all) : null, byTag }
}

export const WEEK_MS = 7 * 24 * 60 * 60_000
export const WEEKS_BACK = 4

export interface ReviewNumbers {
  thisWeek: Week
  lastWeeks: Week[]
  byTag: Week['byTag']
  laterBugs: LaterBug[]
}

export const reviewNumbers = (merged: readonly MergedPr[], now: number): ReviewNumbers => {
  const week = (back: number) => weekOf(merged, new Date(now - (back + 1) * WEEK_MS).toISOString(), new Date(now - back * WEEK_MS + (back === 0 ? 1 : 0)).toISOString())
  const thisWeek = week(0)
  return { thisWeek, lastWeeks: Array.from({ length: WEEKS_BACK }, (_, at) => week(at + 1)), byTag: thisWeek.byTag, laterBugs: laterBugs(merged).filter((bug) => bug.at >= thisWeek.from) }
}

/** What the Activity page shows. Null while no PR of yours merged this week. */
export const readShareOf = ({ thisWeek, lastWeeks, byTag, laterBugs: bugs }: ReviewNumbers): ReadShare | null => {
  if (thisWeek.percent === null) return null
  const at = lastWeeks.findLastIndex((week) => week.percent !== null)
  return {
    percent: thisWeek.percent,
    before: at === -1 ? null : { percent: lastWeeks[at].percent ?? 0, weeks: at + 1 },
    tags: byTag.map(({ tag, lines, percent }) => ({ tag, lines, percent })),
    laterBugs: bugs.map(({ ticket, tag }) => ({ ticket, tag })),
  }
}
