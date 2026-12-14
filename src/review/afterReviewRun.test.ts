import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { afterReviewRun, type AfterReviewDeps } from '../../server/afterReview'
import type { RunRequest, RunView } from '../../server/claude'
import { failReview, finishReview, orderAfterReview, withOpenCycle } from './afterReview'
import { emptyReview, type ReviewState } from './types'

const comment = { id: 1, sectionId: null, path: 'a.go', lineKey: 'k', lineLabel: 'line 1', excerpt: 'x', text: 'fix this', createdAt: '2026-01-01T00:00:00Z' }
const sentCycle = { number: 1, headSha: 'old', startedAt: '2026-01-01T00:00:00Z', sections: null, lineKeys: { 'a.go': ['k'] }, comments: [comment], sentAt: '2026-01-01T00:01:00Z', finishedAt: null, summary: null, replies: [] }
const reviewing = (): ReviewState => ({
  ...emptyReview(),
  target: { cwd: '/home/u/repo', worktree: '/home/u/repo', sessionId: '00000000-0000-4000-8000-000000000000', started: true },
  cycles: [sentCycle],
  nextCommentId: 2,
})
const answer = (status: string, text: string) => `Done.\n\`\`\`json\n{"summary":"S","replies":[{"id":1,"status":"${status}","text":"${text}"}]}\n\`\`\``
const run: RunView = { id: 'run-1', kind: 'review', status: 'done', startedAt: '2026-01-01T00:01:00Z', finishedAt: '2026-01-01T00:05:00Z', sessionId: 's', result: null, events: [] }
const after = { headSha: 'old', typesFirst: false, stackedBranches: [] }

const setUp = async (headNow: string, busy: boolean[] = [], prState = 'open') => {
  const reviewFile = path.join(await mkdtemp(path.join(tmpdir(), 'after-review-')), 'review.json')
  await writeFile(reviewFile, JSON.stringify({ ...reviewing(), revision: 4 }))
  const started: RunRequest[] = []
  const logged: Record<string, unknown>[] = []
  const deps: AfterReviewDeps = {
    reviewFile,
    label: 'o/r#1',
    repo: 'o/r',
    number: 1,
    busyWaitMs: 1,
    isBusy: () => busy.shift() ?? false,
    startRun: (request) => {
      started.push(request)
      return { ...run, id: 'order-1', kind: 'order', status: 'running', finishedAt: null }
    },
    serialized: (_key, work) => work(),
    loadPr: async () => ({ title: 'T', state: prState, baseRef: 'master', headRef: 'b', headSha: headNow, files: [{ path: 'a.go', patch: '@@ -1,1 +1,2 @@\n one\n+two' }], viewed: {} }),
    readSkill: async () => ({ text: 'SKILL', typesFirst: null }),
    syncSkill: async () => undefined,
    recordOrder: async (entry) => logged.push(entry),
  }
  const saved = async () => JSON.parse(await readFile(reviewFile, 'utf8')) as ReviewState
  return { deps, started, logged, saved }
}

describe('what the server does when a review run ends', () => {
  it('closes the cycle with the time Claude ended, and starts ordering when Claude pushed', async () => {
    const { deps, started, logged, saved } = await setUp('new')
    expect(await afterReviewRun(run, answer('fixed', 'done it'), after, deps)).toBe('order started for cycle 2')
    const state = await saved()
    expect(state.cycles[0].finishedAt).toBe('2026-01-01T00:05:00Z')
    expect(state.cycles[0].replies).toEqual([{ id: 1, status: 'done', text: 'done it' }])
    expect(state.handledRuns).toContain('run-1')
    expect(state.cycles[1]).toMatchObject({ number: 2, headSha: 'new', sentAt: null })
    expect(state.revision).toBe(6)
    expect(started).toHaveLength(1)
    expect(started[0]).toMatchObject({ kind: 'order', path: '/home/u/repo', resume: true })
    expect(started[0].prompt).toContain('review cycle 2')
    expect(logged[0]).toMatchObject({ id: 'order-1', pr: 'o/r#1', cycle: 2, status: 'running', pendingFiles: 1, startedBy: 'server' })
  })

  it('closes the cycle and orders nothing when Claude did not push', async () => {
    const { deps, started, saved } = await setUp('old')
    expect(await afterReviewRun(run, answer('fixed', 'x'), after, deps)).toBe('no order: no new commits')
    expect((await saved()).cycles).toHaveLength(1)
    expect(started).toHaveLength(0)
  })

  it.each(['merged', 'closed'])('orders nothing on a %s PR', async (state) => {
    const { deps, started } = await setUp('new', [], state)
    expect(await afterReviewRun(run, answer('fixed', 'x'), after, deps)).toBe(`no order: the PR is ${state}`)
    expect(started).toHaveLength(0)
  })

  it('orders nothing while Claude asks a question', async () => {
    const { deps, started } = await setUp('new')
    expect(await afterReviewRun(run, answer('question', 'which one?'), after, deps)).toBe('no order: Claude asks 1 question')
    expect(started).toHaveLength(0)
  })

  it('waits while another request runs on the PR, then orders', async () => {
    const { deps, started } = await setUp('new', [true, true])
    expect(await afterReviewRun(run, answer('fixed', 'x'), after, deps)).toBe('order started for cycle 2')
    expect(started).toHaveLength(1)
  })

  it('does not close the cycle twice when the page already did', async () => {
    const { deps, saved } = await setUp('old')
    const byPage = finishReview(reviewing(), 'run-1', answer('fixed', 'page'), '2026-01-01T00:05:01Z', () => ({})).state
    await writeFile(deps.reviewFile, JSON.stringify({ ...byPage, revision: 5 }))
    await afterReviewRun(run, answer('fixed', 'server'), after, deps)
    const state = await saved()
    expect(state.revision).toBe(5)
    expect(state.cycles[0].replies[0].text).toBe('page')
  })
})

describe('order decision', () => {
  it('places only the new lines into the steps you were reading', async () => {
    const { deps, started, logged, saved } = await setUp('new')
    const read = { id: 's1', parentId: null, title: 'One', why: '', changedSinceLastCycle: false, keys: { 'a.go': ['gone'] } }
    const state = await saved()
    await writeFile(deps.reviewFile, JSON.stringify({ ...state, cycles: [{ ...state.cycles[0], sections: [read] }] }))
    expect(await afterReviewRun(run, answer('fixed', 'done it'), after, deps)).toBe('order started for cycle 2')
    expect(started[0].prompt).toContain('Keep that order and place only the new lines into it')
    expect(logged[0]).toMatchObject({ mode: 'place', startedBy: 'server' })
    expect((await saved()).cycles[1]).toMatchObject({ headSha: 'old', sections: [{ title: 'One' }] })
  })

  it('starts only for new commits, no questions, lines left, and no order for that commit yet', () => {
    const state = reviewing()
    expect(orderAfterReview(state, 'new', 'old', 0, 2)).toEqual({ start: true })
    expect(orderAfterReview(state, 'new', 'old', 0, 0)).toEqual({ start: false, why: 'every changed line is viewed' })
    const ordered = { ...state, cycles: [...state.cycles, { ...sentCycle, number: 2, headSha: 'new', sentAt: null, sections: [], comments: [] }] }
    expect(orderAfterReview(ordered, 'new', 'old', 0, 2)).toEqual({ start: false, why: 'this commit already has an order' })
  })
})

describe('requests written while Claude works on the cycle before', () => {
  const written = (): ReviewState => withOpenCycle(reviewing(), 'old')
  const withRequest = (): ReviewState => ({ ...written(), cycles: written().cycles.map((cycle) => (cycle.number === 2 ? { ...cycle, comments: [{ ...comment, id: 2, text: 'and this' }] } : cycle)) })

  it('the answer lands in the cycle that was sent', () => {
    const { state } = finishReview(withRequest(), 'run-1', answer('done', 'ok'), 'later', () => ({}))
    expect(state.cycles.map((cycle) => [cycle.number, cycle.finishedAt, cycle.replies.length, cycle.comments.length])).toEqual([[1, 'later', 1, 1], [2, null, 0, 1]])
  })

  it('a failed or blocked turn leaves one open cycle with every request', () => {
    for (const state of [failReview(withRequest(), 'run-1', 'boom', 'later'), finishReview(withRequest(), 'run-1', '```json\n{"blocked":"a merge is in progress"}\n```', 'later', () => ({})).state]) {
      expect(state.cycles).toHaveLength(1)
      expect(state.cycles[0]).toMatchObject({ sentAt: null, comments: [{ id: 1 }, { id: 2 }] })
    }
  })
})
