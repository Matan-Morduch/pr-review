import { assignSections, extractJson, snapshotKeys, UNSORTED_ID } from '../review/sections'
import { mapOpenCycle, withOpenCycle } from '../review/afterReview'
import { openCycle, type ReviewState, type Section, type SectionRange } from '../review/types'
import type { ViewedState } from '../lib/viewed'
import type { ParsedDiff } from '../lib/diff'
import type { HubPr, RestackStep } from '../hub/hub'
import { ownerName } from '../lib/owner'

export type UpdateStatus = 'restacked' | 'skipped' | 'conflict' | 'not-reached'

export interface UpdateResult {
  pr: number
  status: UpdateStatus
  note: string
  files: string[]
  excerpt: string
}

export interface StoppedUpdate {
  repo: string
  number: number
  reason: string
  files: string[]
  // The two sides of the conflict, as Claude saw them.
  excerpt: string
  // PRs on top of this one that were not updated either.
  waits: number[]
  at: string
}
export type StoppedUpdates = Record<string, StoppedUpdate>

const STATUSES = new Set<string>(['restacked', 'skipped', 'conflict', 'not-reached'])
const MAX_EXCERPT = 4000
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '').slice(0, 20) : [])

const jsonOf = (answer: string): Record<string, unknown> | null => {
  try {
    const json = extractJson(answer)
    return isRecord(json) ? json : null
  } catch {
    return null
  }
}

// An answer from before "files" and "excerpt" were asked for has only the note.
export const parseUpdate = (answer: string): UpdateResult[] => {
  const results = jsonOf(answer)?.results
  if (!Array.isArray(results)) return []
  return results.flatMap((entry): UpdateResult[] => {
    if (!isRecord(entry) || !Number.isInteger(Number(entry.pr)) || typeof entry.status !== 'string' || !STATUSES.has(entry.status)) return []
    return [{ pr: Number(entry.pr), status: entry.status as UpdateStatus, note: text(entry.note), files: texts(entry.files), excerpt: typeof entry.excerpt === 'string' ? entry.excerpt.slice(0, MAX_EXCERPT) : '' }]
  })
}

const reasonOf = ({ files, note }: UpdateResult): string => {
  const why = note || 'both sides changed the same lines'
  if (files.length === 0) return why
  const named = files.length > 2 ? `${files.slice(0, 2).join(', ')} and ${files.length - 2} more` : files.join(' and ')
  return `Conflict in ${named}: ${why}`
}

export const updateKey = (repo: string, number: number) => `${repo}#${number}`.toLowerCase()

export const withUpdate = (before: StoppedUpdates, repo: string, results: readonly UpdateResult[], at: string): StoppedUpdates => {
  const after = { ...before }
  for (const result of results) if (result.status === 'restacked') delete after[updateKey(repo, result.pr)]
  const stopped = results.filter((result) => result.status === 'conflict')
  const waits = results.filter((result) => result.status === 'not-reached').map((result) => result.pr)
  for (const result of stopped) after[updateKey(repo, result.pr)] = { repo, number: result.pr, reason: reasonOf(result), files: result.files, excerpt: result.excerpt, waits, at }
  return after
}

export const withoutUpdate = (before: StoppedUpdates, repo: string, number: number): StoppedUpdates => {
  const { [updateKey(repo, number)]: _done, ...rest } = before
  return rest
}

// Somebody can also update the branch by hand, or close the PR: then nothing is stopped any more.
export const stillStopped = (stored: StoppedUpdates, prs: readonly { repo: string; number: number; state: string; behindParent: boolean; onMergedParent?: boolean }[]): StoppedUpdate[] =>
  Object.values(stored).filter((stopped) => {
    const pr = prs.find((candidate) => updateKey(candidate.repo, candidate.number) === updateKey(stopped.repo, stopped.number))
    return !pr || (pr.state === 'open' && (pr.behindParent || pr.onMergedParent === true))
  })

const numbers = (list: readonly number[]) => list.map((number) => `#${number}`).join(', ')

export const stoppedText = (stopped: StoppedUpdate): string =>
  [
    `#${stopped.number} was not changed: nothing was pushed.`,
    stopped.waits.length > 0 ? `${numbers(stopped.waits)} wait${stopped.waits.length === 1 ? 's' : ''} too.` : '',
    'Claude can resolve it. You then review only that, as one step.',
  ]
    .filter(Boolean)
    .join(' ')

/* ---------- letting Claude resolve it ---------- */

interface PrBranch {
  number: number
  headRef: string
  worktree: string
}

export const resolvePrompt = (repo: string, pr: PrBranch, onto: string, stopped: StoppedUpdate): string =>
  [
    `The branch \`${pr.headRef}\` of PR #${pr.number} of ${repo} must be rebased onto \`origin/${onto}\`. An earlier try stopped on a conflict and pushed nothing:`,
    stopped.reason,
    '',
    `Do it now, in ${pr.worktree}:`,
    `- \`git fetch origin\`, then rebase \`${pr.headRef}\` onto \`origin/${onto}\`. When the parent's own old commits are still in the branch, leave them out with \`git rebase --onto\`.`,
    '- Resolve the conflict so that both changes keep doing what they were made for. When you cannot know which side is right, do not guess: abort the rebase, push nothing and answer with "resolved": false and the question.',
    '- Build, and run the tests of the packages you touched.',
    '- Push with `git push --force-with-lease`. Push only this branch.',
    'Do not change any PR base, do not merge, do not mark a PR ready, do not touch another branch.',
    '',
    `${ownerName()} reviews only your resolution. So name every place where you had to decide something, with the line numbers of the files as they are after your push. Lines that only moved do not belong there.`,
    'End your reply with exactly one fenced json block:',
    '```json',
    '{"resolved": true, "summary": "what both sides wanted and how you joined them, two sentences at most", "ranges": [{"path": "go/billing/return.go", "start": 12, "end": 18}]}',
    '```',
  ].join('\n')

export interface Resolution {
  resolved: boolean
  summary: string
  ranges: SectionRange[]
}

export const parseResolution = (answer: string): Resolution | null => {
  const json = jsonOf(answer)
  if (!json || typeof json.resolved !== 'boolean') return null
  const ranges = Array.isArray(json.ranges) ? json.ranges.flatMap((range): SectionRange[] => (isRecord(range) && typeof range.path === 'string' ? [typeof range.start === 'number' ? { path: range.path, start: range.start, end: typeof range.end === 'number' ? range.end : range.start } : { path: range.path }] : [])) : []
  return { resolved: json.resolved, summary: text(json.summary), ranges }
}

export const RESOLUTION_ID = 'resolution'

const without = (section: Section, taken: Readonly<Record<string, string[]>>): Section => ({ ...section, keys: Object.fromEntries(Object.entries(section.keys).map(([path, keys]) => [path, keys.filter((key) => !(taken[path] ?? []).includes(key))] as const).filter(([, keys]) => keys.length > 0)) })

// The lines Claude decided on become the first step. Steps you already had stay behind it, without those lines.
export const withResolutionStep = (state: ReviewState, resolution: Resolution, diffs: ReadonlyMap<string, ParsedDiff>, viewed: ViewedState, headSha: string): ReviewState | null => {
  const plan = { id: RESOLUTION_ID, parent: null, title: 'The conflict Claude resolved', calledBy: [], kind: 'code' as const, defines: [], why: resolution.summary, ranges: resolution.ranges }
  const sections = assignSections([plan], diffs, viewed, null)
  const step = sections.find((section) => section.id !== UNSORTED_ID)
  if (!step) return null
  const opened = withOpenCycle(state, headSha)
  const kept = (openCycle(opened)?.sections ?? []).filter((section) => section.id !== RESOLUTION_ID && section.id !== UNSORTED_ID).map((section) => without(section, step.keys)).filter((section) => Object.keys(section.keys).length > 0)
  // What else the update changed is in no step yet. It is shown as such, never left out.
  const changes = snapshotKeys(diffs)
  const rest = sections.filter((section) => section !== step).map((section) => kept.reduce((left, other) => without(left, other.keys), section)).filter((section) => Object.entries(section.keys).some(([path, keys]) => keys.some((key) => changes[path]?.includes(key))))
  return mapOpenCycle(opened, (cycle) => ({ ...cycle, headSha, sections: [{ ...step, id: RESOLUTION_ID, parentId: null }, ...kept, ...rest], lineKeys: changes }))
}

// Where the update can run: the session of the parent, else of a PR that moves. A merged parent's session is done with its work and may be busy or gone, so only the PRs that move count; with no session among them the server opens one.
export const sessionRefs = (steps: readonly RestackStep<Pick<HubPr, 'repo' | 'number'>>[]): string[] => {
  const root = steps[0]?.onto
  if (!root) return []
  const moving = steps.map((step) => step.pr)
  return (steps[0].ontoMerged ? moving : [root, ...moving]).map((pr) => `${pr.repo}#${pr.number}`)
}
