import { describe, expect, it } from 'vitest'
import { changeFingerprintInput, type MergeFacts, nextMergeStep, parseFixAnswer } from './mergeDecision'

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
  hasSession: true,
  fixAttempts: 0,
  ...change,
})

describe('the next step of a queued merge', () => {
  it('merges only when approved, parents merged, no conflicts, ready and checks green', () => {
    expect(nextMergeStep(facts())).toEqual({ do: 'merge' })
    expect(nextMergeStep(facts({ checks: null }))).toEqual({ do: 'merge' })
    expect(nextMergeStep(facts({ approved: 'no' }))).toMatchObject({ do: 'wait', needsYou: true })
    expect(nextMergeStep(facts({ approved: 'changed' }))).toMatchObject({ do: 'wait', needsYou: true })
    expect(nextMergeStep(facts({ openParent: 12 }))).toEqual({ do: 'wait', note: 'waits for #12 to merge first', needsYou: false })
    expect(nextMergeStep(facts({ checks: 'PENDING', mergeState: 'BLOCKED' }))).toMatchObject({ do: 'wait', note: 'checks are running', needsYou: false })
    expect(nextMergeStep(facts({ checks: 'FAILURE', mergeState: 'UNSTABLE' }))).toMatchObject({ do: 'wait', needsYou: true })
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
    expect(nextMergeStep(facts({ mergeable: 'CONFLICTING', hasSession: false }))).toMatchObject({ do: 'wait', needsYou: true })
    expect(nextMergeStep(facts({ mergeable: 'CONFLICTING', fixAttempts: 2 }))).toMatchObject({ do: 'stop' })
    expect(nextMergeStep(facts({ draft: true, mergeState: 'DRAFT' }))).toEqual({ do: 'ready' })
  })

  it('ends for a merged or closed PR', () => {
    expect(nextMergeStep(facts({ state: 'merged' }))).toMatchObject({ do: 'done' })
    expect(nextMergeStep(facts({ state: 'closed' }))).toMatchObject({ do: 'stop' })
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
