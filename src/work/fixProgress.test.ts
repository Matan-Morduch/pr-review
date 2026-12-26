import { describe, expect, it } from 'vitest'
import { fixAttempts, type FixAttemptJob } from './fixProgress'

describe('which pull request a fix is on now', () => {
  const job = (change: Partial<FixAttemptJob>): FixAttemptJob => ({ kind: 'verify', state: 'done', createdAt: '2026-12-08T18:00:00Z', input: {}, result: null, ...change })
  const failedTest = job({ input: { pr: '14235' }, result: { fixed: false } })

  it('moves to the pull request the fix job opened after a failed dev test', () => {
    const refix = job({ kind: 'fix', createdAt: '2026-12-08T18:30:00Z', result: { prUrl: 'https://github.com/o/r/pull/14322' } })
    expect(fixAttempts(14235, [failedTest, refix])).toEqual([14235, 14322])
    expect(fixAttempts(14235, [job({ input: { pr: '14235' }, result: { fixed: true } }), refix])).toEqual([14235])
  })

  it('ignores fix jobs from before the failed dev test', () => {
    expect(fixAttempts(14235, [job({ kind: 'fix', createdAt: '2026-12-08T17:00:00Z', result: { prUrl: 'https://github.com/o/r/pull/1' } }), failedTest])).toEqual([14235])
  })
})
