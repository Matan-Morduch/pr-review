import { type ConflictFixShown, type Line, previewDecision, type PreviewState, type PreviewTest, type PrFacts, type RetestWait } from './previewTest'

/** What a pushed fix waits for, asked every 30 seconds until the preview runs it. */
export const retestWaitAfter = (before: RetestWait | null | undefined, { state, sha, pr }: { state: PreviewState; sha: string; pr: PrFacts | null }, now: number): RetestWait => {
  const kept = before?.sha === sha ? before : null
  // GitHub works it out again each time the base moves.
  if (kept?.check.conflict && state === 'missing' && pr?.mergeable === 'unknown') return kept
  const hadConflict = kept?.check.conflict === true && pr?.mergeable !== 'conflicting'
  const since = kept && !hadConflict ? kept.since : new Date(now).toISOString()
  const { do: next, check } = previewDecision(state, sha, since, now, pr)
  return { sha, since, check, stuck: next === 'block' || check.conflict === true }
}

export interface FixStep {
  name: 'Fix' | 'New preview' | 'Test again'
  state: 'done' | 'now' | 'stuck' | 'next'
  text: string
  at: string | null
}

export interface FixProgress {
  stage: 'fixing' | 'preview' | 'stuck' | 'testing' | 'passed' | 'bug'
  title: string
  steps: [FixStep, FixStep, FixStep]
  // The run to watch while it works.
  watch: string | null
}

const ORDER = ['fixing', 'pushed', 'retesting', 'retested'] as const

/** Where the fixes you clicked are, told once at the top. With more than one, the one furthest behind. */
export const fixProgressOf = (test: Pick<PreviewTest, 'retest'>, lines: readonly Line[], conflictFix: ConflictFixShown | null = null): FixProgress | null => {
  const fixed = lines.flatMap((line) => (line.fix && line.fix.stage !== 'failed' ? [{ line, fix: line.fix, rank: ORDER.indexOf(line.fix.stage) }] : []))
  if (fixed.length === 0) return null
  const rank = Math.min(...fixed.map((one) => one.rank))
  const behind = fixed.filter((one) => one.rank === rank)
  const { fix } = behind[0]
  const bugs = `${behind.length === fixed.length ? '' : `${behind.length} of `}${fixed.length} bug${fixed.length === 1 ? '' : 's'}`
  const newest = fixed.reduce((latest, one) => ((one.fix.doneAt ?? '') > (latest.fix.doneAt ?? '') ? one : latest))
  const done: FixStep = { name: 'Fix', state: 'done', text: `commit ${newest.fix.commit.slice(0, 7)}`, at: newest.fix.doneAt }
  const preview: FixStep = { name: 'New preview', state: 'done', text: 'built', at: null }
  const next = (name: FixStep['name']): FixStep => ({ name, state: 'next', text: name === 'Test again' ? 'starts by itself' : 'then GitHub builds it', at: null })
  if (fix.stage === 'fixing') return { stage: 'fixing', title: `Claude is fixing ${bugs}`, watch: `job:${fix.job}`, steps: [{ name: 'Fix', state: 'now', text: 'started', at: fix.at }, next('New preview'), next('Test again')] }
  if (fix.stage === 'pushed') {
    const wait = test.retest
    if (conflictFix?.show === 'running') return { stage: 'preview', title: 'Fixed. Claude is resolving merge conflicts', watch: conflictFix.run, steps: [done, { name: 'New preview', state: 'now', text: 'after the merge conflicts are resolved', at: null }, next('Test again')] }
    if (wait?.stuck && conflictFix?.show !== 'pushed') return { stage: 'stuck', title: wait.check.conflict ? 'Fixed, but not tested again: merge conflicts' : 'Fixed, but not tested again: no new preview', watch: null, steps: [done, { name: 'New preview', state: 'stuck', text: wait.check.text, at: null }, next('Test again')] }
    return { stage: 'preview', title: 'Fixed. Waiting for the new preview', watch: null, steps: [done, { name: 'New preview', state: 'now', text: 'GitHub builds it, mostly in 3 to 5 minutes', at: wait?.since ?? null }, next('Test again')] }
  }
  if (fix.stage === 'retesting') return { stage: 'testing', title: 'Testing the fix again', watch: fix.retest && `job:${fix.retest}`, steps: [done, preview, { name: 'Test again', state: 'now', text: 'started', at: fix.retestAt }] }
  const open = fixed.filter(({ line }) => line.state !== 'green' && line.state !== 'not-a-bug')
  const unfinished = open.some((one) => one.fix.retestFailed)
  return open.length === 0
    ? { stage: 'passed', title: 'Fixed, tested again, and it works', watch: null, steps: [done, preview, { name: 'Test again', state: 'done', text: 'passed', at: fix.retestDoneAt }] }
    : { stage: 'bug', title: unfinished ? 'Fixed, but the new test could not finish' : 'Fixed and tested again, but still a bug', watch: null, steps: [done, preview, { name: 'Test again', state: 'stuck', text: unfinished ? 'could not finish' : 'found a bug', at: fix.retestDoneAt }] }
}
