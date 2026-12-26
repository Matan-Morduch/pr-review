import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { RunRequest } from '../../server/claude'
import { type HeldDeps, retryHeldReview } from '../../server/heldReviews'
import { failReview, finishReview } from './afterReview'
import { emptyReview, type ReviewState } from './types'

const comment = { id: 1, sectionId: null, path: 'a.go', lineKey: 'k', lineLabel: 'line 1', excerpt: 'x', text: 'fix this', createdAt: '2026-01-01T00:00:00Z' }
const open = { number: 1, headSha: 'old', startedAt: '2026-01-01T00:00:00Z', sections: null, lineKeys: {}, comments: [comment], sentAt: null, finishedAt: null, summary: null, replies: [] }
const held = { reason: 'a rebase is in progress', since: '2026-01-01T00:02:00Z', by: 'check' as const }
const waiting: ReviewState = { ...emptyReview(), target: { cwd: '/r', worktree: '/r', sessionId: 's', started: true }, cycles: [{ ...open, held }], nextCommentId: 2 }

const setUp = async (state: ReviewState, over: Partial<HeldDeps> = {}) => {
  const reviewFile = path.join(await mkdtemp(path.join(tmpdir(), 'held-')), 'o__r__1.review.json')
  await writeFile(reviewFile, JSON.stringify({ ...state, revision: 7 }))
  const started: RunRequest[] = []
  const notes: string[] = []
  const deps: HeldDeps = {
    reviewFile,
    label: 'o/r#1',
    isBusy: () => false,
    serialized: (_key, work) => work(),
    worktreeState: async () => ({ busy: false, reason: null }),
    loadPr: async () => ({ title: 'T', state: 'open', baseRef: 'master', headRef: 'b', headSha: 'new' }),
    readRules: async () => 'RULES',
    startReview: (request) => {
      started.push(request)
      return { id: 'r1', kind: 'review', status: 'running', startedAt: '', finishedAt: null, sessionId: 's', result: null, events: [] }
    },
    note: (text) => notes.push(text),
    now: () => '2026-01-01T01:00:00Z',
    ...over,
  }
  return { deps, started, notes, saved: async () => JSON.parse(await readFile(reviewFile, 'utf8')) as ReviewState }
}

describe('a review that waits, retried by the server', () => {
  it('is sent once the branch is free, and the log says so', async () => {
    const { deps, started, notes, saved } = await setUp(waiting)
    expect(await retryHeldReview(deps)).toBe('sent')
    expect(started[0]).toMatchObject({ kind: 'review', path: '/r', resume: true })
    expect(started[0].prompt).toContain('fix this')
    expect(started[0].prompt).toContain('held back earlier because the checkout was busy (a rebase is in progress)')
    expect((await saved()).cycles[0]).toMatchObject({ sentAt: '2026-01-01T01:00:00Z', held: null })
    expect((await saved()).revision).toBe(8)
    expect(notes).toEqual(['Sent your waiting review of #1: the branch is free'])
  })

  it('keeps waiting while the branch is busy and says when it looked', async () => {
    const { deps, started, saved } = await setUp(waiting, { worktreeState: async () => ({ busy: true, reason: 'a merge is in progress' }) })
    expect(await retryHeldReview(deps)).toBe('still waiting: a merge is in progress')
    expect(started).toEqual([])
    expect((await saved()).cycles[0].held).toMatchObject({ reason: 'a merge is in progress', since: held.since, checkedAt: '2026-01-01T01:00:00Z' })
  })

  it('is sent when the only uncommitted changes are what its own earlier review wrote, which only that review can commit', async () => {
    const reviewed = { ...open, number: 1, sentAt: '2026-01-01T00:00:10Z', finishedAt: '2026-01-01T00:01:00Z', comments: [comment] }
    const state: ReviewState = { ...waiting, cycles: [reviewed, { ...open, number: 2, held: { ...held, reason: '2 files have uncommitted changes' } }] }
    const leftovers = [
      { path: 'a.go', at: '2026-01-01T00:00:30Z' },
      { path: 'b.go', at: '2026-01-01T00:00:40Z' },
    ]
    const { deps, started, notes } = await setUp(state, { worktreeState: async () => ({ busy: true, reason: '2 files have uncommitted changes', uncommitted: leftovers }) })
    expect(await retryHeldReview(deps)).toBe('sent')
    expect(started[0].prompt).toContain('The uncommitted changes in 2 files were written by this session during an earlier review cycle')
    expect(notes).toEqual(['Sent your waiting review of #1: the uncommitted changes are its own'])
    const later = await setUp(state, { worktreeState: async () => ({ busy: true, reason: '2 files have uncommitted changes', uncommitted: [leftovers[0], { path: 'b.go', at: '2026-01-01T00:30:00Z' }] }) })
    expect(await retryHeldReview(later.deps)).toBe('still waiting: 2 files have uncommitted changes')
  })

  it('waits half an hour after Claude itself found the checkout busy, so it does not start every two minutes all night', async () => {
    const byClaude = (since: string): ReviewState => ({ ...waiting, cycles: [{ ...open, held: { ...held, since, by: 'claude' } }] })
    const soon = await setUp(byClaude('2026-01-01T00:45:00Z'))
    expect(await retryHeldReview(soon.deps)).toBe('a moment ago somebody worked in the folder of this PR')
    expect(soon.started).toEqual([])
    expect(await retryHeldReview((await setUp(byClaude('2026-01-01T00:30:00Z'))).deps)).toBe('sent')
  })

  it('does nothing when nothing waits, when Claude works, or when you stopped waiting meanwhile', async () => {
    expect(await retryHeldReview((await setUp({ ...waiting, cycles: [open] })).deps)).toBe('nothing waits')
    expect(await retryHeldReview((await setUp(waiting, { isBusy: () => true })).deps)).toBe('Claude is busy on this PR')
    const changed = await setUp(waiting)
    const rules = async () => {
      await writeFile(changed.deps.reviewFile, JSON.stringify({ ...waiting, cycles: [open] }))
      return 'RULES'
    }
    expect(await retryHeldReview({ ...changed.deps, readRules: rules })).toBe('changed meanwhile')
    expect(changed.started).toEqual([])
  })

  it('drops the wait of a merged PR', async () => {
    const { deps, saved } = await setUp(waiting, { loadPr: async () => ({ title: 'T', state: 'merged', baseRef: 'm', headRef: 'b', headSha: 'new' }) })
    expect(await retryHeldReview(deps)).toBe('the PR is merged')
    expect((await saved()).cycles[0].held).toBeNull()
  })

  it('a review refused by a busy session waits for that session', () => {
    const sent: ReviewState = { ...waiting, cycles: [{ ...open, sentAt: '2026-01-01T00:01:00Z' }] }
    const failed = failReview(sent, 'run-1', 'Error: Session ID 123 is already in use.', '2026-01-01T00:03:00Z')
    expect(failed.cycles[0]).toMatchObject({ sentAt: null, held: { waitsFor: 'session', since: '2026-01-01T00:03:00Z' } })
    expect(failReview(sent, 'run-1', 'boom', 'x').cycles[0]).toMatchObject({ sentAt: null })
    expect(failReview(sent, 'run-1', 'boom', 'x').cycles[0].held).toBeUndefined()
  })

  it('new answers start unread', () => {
    const sent: ReviewState = { ...waiting, cycles: [{ ...open, sentAt: 'x' }] }
    expect(finishReview(sent, 'r', '```json\n{"summary":"","replies":[]}\n```', 'y', () => ({})).state.cycles[0].repliesRead).toBe(false)
  })
})
