import { describe, expect, it } from 'vitest'
import { type Job, needsYou, rolloutRetries, waitsForRollout } from './jobs'
import { demoProgress } from './automation'

const ROLLING = 'Commit 72577231 is not fully rolled out on demo (one check). Still rolling out: frontend-service-parent (1 of 2 new replicas updated).'
const NOW = Date.parse('2026-12-07T12:00:00Z')
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()

const verify = (change: Partial<Job>): Job => ({
  id: 'v1',
  ticket: 'ANCR-1',
  kind: 'verify',
  subject: '#14133',
  input: { bugs: 'ANCR-9045', pr: '14133', sha: '72577231' },
  state: 'done',
  by: 'app',
  createdAt: minutesAgo(20),
  startedAt: minutesAgo(20),
  finishedAt: minutesAgo(10),
  result: { fixed: null, rolledOut: false, detail: ROLLING },
  answer: null,
  seen: false,
  ...change,
})

describe('a dev test on demo that stopped because demo was still rolling out', () => {
  it('waits for the rollout, by the field or by the words of older answers', () => {
    expect(waitsForRollout(verify({}))).toBe(true)
    expect(waitsForRollout(verify({ result: { fixed: null, detail: ROLLING } }))).toBe(true)
    expect(waitsForRollout(verify({ result: { fixed: null, detail: 'login failed' } }))).toBe(false)
    expect(waitsForRollout(verify({ result: { fixed: false, rolledOut: false, detail: ROLLING } }))).toBe(false)
  })

  it('starts again by itself five minutes after it stopped, counting the tries', () => {
    expect(rolloutRetries([verify({ finishedAt: minutesAgo(3) })], NOW)).toEqual([])
    expect(rolloutRetries([verify({})], NOW)).toEqual([{ kind: 'verify', subject: '#14133', input: { bugs: 'ANCR-9045', pr: '14133', sha: '72577231', rolloutTry: '1' } }])
  })

  it('looks only at the latest run of each pull request and gives up after an hour of tries', () => {
    expect(rolloutRetries([verify({}), verify({ id: 'v2', result: { fixed: true, detail: 'works' } })], NOW)).toEqual([])
    expect(rolloutRetries([verify({ input: { pr: '14133', rolloutTry: '12' } })], NOW)).toEqual([])
    expect(rolloutRetries([verify({ stopped: true })], NOW)).toEqual([])
  })

  it('does not need Matan while it still retries, and does once it gave up', () => {
    expect(needsYou(verify({}))).toBe(false)
    expect(needsYou(verify({ input: { pr: '14133', rolloutTry: '12' } }))).toBe(true)
  })

  it('shows the dev test as waiting for demo, not as a problem', () => {
    const tested = demoProgress(null, verify({}), 'Failed QA')[2]
    expect(tested.state).toBe('now')
    expect(tested.title).toBe('Dev test waits for demo to finish rolling out')
  })
})
