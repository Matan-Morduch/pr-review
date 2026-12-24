import { describe, expect, it } from 'vitest'
import { judgePrompt, parseJudgeAnswer, afterCheckFix, changeFingerprintInput, checkFixPrompt, type MergeFacts, nextMergeStep, parseFixAnswer } from './mergeDecision'

const facts = (change: Partial<MergeFacts> = {}): MergeFacts => ({
  state: 'open',
  draft: false,
  approved: 'yes',
  openParent: null,
  mergeable: 'MERGEABLE',
  mergeState: 'CLEAN',
  checks: 'SUCCESS',
  review: null,
  busy: false,
  fixAttempts: 0,
  checkFixAttempts: 0,
  sinceCheckFixMs: null,
  logicChange: null,
  ...change,
})

describe('the next step of a queued merge', () => {
  it('merges only when approved, parents merged, no conflicts, ready and checks green', () => {
    expect(nextMergeStep(facts())).toEqual({ do: 'merge' })
    expect(nextMergeStep(facts({ checks: null }))).toEqual({ do: 'merge' })
    expect(nextMergeStep(facts({ approved: 'no' }))).toMatchObject({ do: 'wait', needsYou: true })
    expect(nextMergeStep(facts({ approved: 'changed', logicChange: 'a condition changed' }))).toMatchObject({ do: 'wait', needsYou: true })
    expect(nextMergeStep(facts({ openParent: 12 }))).toEqual({ do: 'wait', note: 'waits for #12 to merge first', needsYou: false })
    expect(nextMergeStep(facts({ checks: 'PENDING', mergeState: 'BLOCKED' }))).toMatchObject({ do: 'wait', note: 'checks are running', needsYou: false })
    expect(nextMergeStep(facts({ checks: 'FAILURE', mergeState: 'UNSTABLE' }))).toEqual({ do: 'fix-checks' })
    expect(nextMergeStep(facts({ mergeState: 'BLOCKED' }))).toMatchObject({ do: 'wait', needsYou: true })
    expect(nextMergeStep(facts({ mergeable: 'UNKNOWN' }))).toMatchObject({ do: 'wait', needsYou: false })
  })

  it('waits for the parent before anything else is done to the PR', () => {
    expect(nextMergeStep(facts({ openParent: 12, draft: true, mergeable: 'CONFLICTING' }))).toMatchObject({ do: 'wait' })
  })

  it('has conflicts fixed before a draft is marked ready, and gives up after two fixes', () => {
    expect(nextMergeStep(facts({ draft: true, mergeState: 'DRAFT', mergeable: 'CONFLICTING' }))).toEqual({ do: 'fix', why: 'conflicts' })
    expect(nextMergeStep(facts({ mergeState: 'BEHIND' }))).toEqual({ do: 'fix', why: 'behind' })
    expect(nextMergeStep(facts({ mergeable: 'CONFLICTING', busy: true }))).toMatchObject({ do: 'wait', needsYou: false })
    expect(nextMergeStep(facts({ mergeable: 'CONFLICTING', fixAttempts: 2 }))).toMatchObject({ do: 'stop' })
    expect(nextMergeStep(facts({ draft: true, mergeState: 'DRAFT' }))).toEqual({ do: 'ready' })
  })

  it('ends for a merged or closed PR', () => {
    expect(nextMergeStep(facts({ state: 'merged' }))).toMatchObject({ do: 'done' })
    expect(nextMergeStep(facts({ state: 'closed' }))).toMatchObject({ do: 'drop' })
  })
})

describe('what counts as the same change', () => {
  it('ignores context lines and line numbers, not added or removed lines', () => {
    const before = [{ filename: 'a.go', status: 'modified', patch: '@@ -1,3 +1,4 @@\n one\n+two\n three' }]
    const moved = [{ filename: 'a.go', status: 'modified', patch: '@@ -9,3 +9,4 @@\n other\n+two\n three' }]
    const changed = [{ filename: 'a.go', status: 'modified', patch: '@@ -1,3 +1,4 @@\n one\n+2\n three' }]
    expect(changeFingerprintInput(moved)).toBe(changeFingerprintInput(before))
    expect(changeFingerprintInput(changed)).not.toBe(changeFingerprintInput(before))
  })
})

describe("Claude's answer to a merge fix", () => {
  it('reads the last result object and nothing else', () => {
    expect(parseFixAnswer('did it\n{"result": "pushed", "logicChanged": false, "summary": "merged"}')).toEqual({ result: 'pushed', logicChanged: false, summary: 'merged' })
    expect(parseFixAnswer('{"result":"stopped","logicChanged":true,"summary":"x"}')?.result).toBe('stopped')
    expect(parseFixAnswer('all good')).toBeNull()
    expect(parseFixAnswer('{"result": "maybe"}')).toBeNull()
  })
})

describe('failed checks on a queued pull request', () => {
  const failed = (change: Partial<MergeFacts> = {}) => nextMergeStep(facts({ checks: 'FAILURE', mergeState: 'UNSTABLE', ...change }))

  it('asks Claude to get them green, also when the pull request has no session yet', () => {
    expect(failed()).toEqual({ do: 'fix-checks' })
    expect(failed({ checks: 'ERROR' })).toEqual({ do: 'fix-checks' })
  })

  it('waits while Claude is busy, and for the new run to show up after a fix', () => {
    expect(failed({ busy: true })).toMatchObject({ do: 'wait', needsYou: false })
    expect(failed({ checkFixAttempts: 1, sinceCheckFixMs: 60_000 })).toMatchObject({ do: 'wait', needsYou: false })
    expect(failed({ checkFixAttempts: 1, sinceCheckFixMs: 4 * 60_000 })).toEqual({ do: 'fix-checks' })
  })

  it('stops after three tries', () => {
    expect(failed({ checkFixAttempts: 3, sinceCheckFixMs: 10 * 60_000 })).toMatchObject({ do: 'stop' })
  })

  it('does not start before you approved, or while a parent is open', () => {
    expect(failed({ approved: 'no' })).toMatchObject({ do: 'wait', needsYou: true })
    expect(failed({ approved: 'changed' })).toEqual({ do: 'judge' })
    expect(failed({ openParent: 7 })).toMatchObject({ do: 'wait' })
  })

  it('keeps your approval only for a pushed fix that does not change behaviour', () => {
    const answer = (result: 'pushed' | 'rerun' | 'stopped' | 'blocked', logicChanged = false) => afterCheckFix({ result, logicChanged, summary: 'lint' }, '')
    expect(answer('pushed')).toMatchObject({ keep: 'approval' })
    expect(answer('pushed', true)).toMatchObject({ keep: 'nothing' })
    expect(answer('rerun')).toMatchObject({ keep: 'nothing' })
    expect(answer('blocked')).toMatchObject({ keep: 'nothing' })
    expect(answer('stopped')).toMatchObject({ stop: true })
    expect(afterCheckFix(null, 'ssh failed')).toEqual({ stop: true, note: 'Claude could not work on the failed checks: ssh failed' })
  })

  it('reads a rerun answer and tells Claude where the line is', () => {
    expect(parseFixAnswer('done\n{"result": "rerun", "logicChanged": false, "summary": "flaky"}')).toEqual({ result: 'rerun', logicChanged: false, summary: 'flaky' })
    const prompt = checkFixPrompt({ number: 12, headRef: 'me/fix', baseRef: 'master' }, 2)
    expect(prompt).toContain('attempt 2 of 3')
    expect(prompt).toContain('skipping or deleting a test')
    expect(prompt).toContain('Never merge the pull request yourself')
  })
})

describe('a pull request that changed after you approved it', () => {
  const changed = (change: Partial<MergeFacts> = {}) => nextMergeStep(facts({ approved: 'changed', ...change }))

  it('lets Claude decide whether the logic changed, instead of asking you', () => {
    expect(changed()).toEqual({ do: 'judge' })
    expect(changed({ busy: true })).toMatchObject({ do: 'wait', needsYou: false })
  })

  it('asks you only when the logic changed, and says what changed', () => {
    expect(changed({ logicChange: 'A nil check was added.' })).toEqual({ do: 'wait', needsYou: true, note: 'its logic changed since you approved: review and approve again. A nil check was added.' })
  })

  it('reads the verdict, and treats an unreadable one as no verdict', () => {
    expect(parseJudgeAnswer('ok\n{"logicChanged": false, "summary": "import order"}')).toEqual({ logicChanged: false, summary: 'import order' })
    expect(parseJudgeAnswer('{"logicChanged": "no"}')).toBeNull()
    expect(parseJudgeAnswer('no json')).toBeNull()
    expect(judgePrompt({ number: 3, headRef: 'me/x', baseRef: 'master' }, 'aaa', 'bbb')).toContain('When you are not sure, it is a logic change')
  })
})

describe('trying a stopped merge again', () => {
  it('puts your note for Claude into the fix and the check prompts', async () => {
    const { fixPrompt } = await import('./mergeDecision')
    const pr = { number: 13838, headRef: 'me/x', baseRef: 'master' }
    expect(fixPrompt(pr, 'conflicts', 'Keep master’s version of the generated files.')).toContain('The reviewer adds: Keep master’s version of the generated files.')
    expect(checkFixPrompt(pr, 1, 'The lint failure is from this PR.')).toContain('The reviewer adds: The lint failure is from this PR.')
    expect(fixPrompt(pr, 'conflicts')).not.toContain('The reviewer adds')
  })
})

describe('resolving merge conflicts', () => {
  it('lets Claude resolve every conflict that leaves what the PR does unchanged, and stop only for a behaviour decision', async () => {
    const { fixPrompt } = await import('./mergeDecision')
    const prompt = fixPrompt({ number: 14734, headRef: 'me/x', baseRef: 'master' }, 'conflicts')
    expect(prompt).toContain('Resolve every conflict whose resolution leaves what this PR does unchanged')
    expect(prompt).toContain('both sides added entries to the same list, enum, registry or map')
    expect(prompt).toContain('the base renamed, moved or changed the signature of something this PR uses')
    expect(prompt).toContain('regenerate it')
    expect(prompt).toContain('Stop only when')
  })
})

describe('the same conflict fix, asked from the preview dev test', () => {
  it('opens with why the preview needs it and keeps every step, the push rule and the answer of the merge queue', async () => {
    const { fixPrompt } = await import('./mergeDecision')
    const pr = { number: 15416, headRef: 'ancr-5737-f1', baseRef: 'master' }
    const queue = fixPrompt(pr, 'conflicts')
    const preview = fixPrompt(pr, 'conflicts', '', 'preview')
    expect(queue.startsWith('This is the merge queue of the PR review app. PR #15416')).toBe(true)
    expect(preview.startsWith('This is the preview dev test of the PR review app. PR #15416 (branch `ancr-5737-f1`) has conflicts with `master`, so GitHub builds no preview of it')).toBe(true)
    expect(preview).not.toContain('queued to merge')
    const rest = (prompt: string) => prompt.slice(prompt.indexOf('\n'))
    expect(rest(preview)).toBe(rest(queue))
    expect(preview).toContain('`git merge --no-commit origin/master`')
    expect(preview).toContain('push the branch (no force push)')
    expect(preview).toContain('never `--no-verify`')
  })
})
