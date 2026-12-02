import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { type AfterOrderDeps, afterOrderRun } from '../../server/afterOrder'
import type { RunRequest, RunView } from '../../server/claude'
import { emptyReview, type ReviewState } from './types'

const patch = ['@@ -1,1 +1,5 @@', ' package a', '+func One() {', '+}', '+func Two() {', '+}'].join('\n')
const run: RunView = { id: 'order-1', kind: 'order', status: 'done', startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T00:01:00Z', sessionId: 's', result: null, events: [] }
const plan = (...sections: { id: string; title: string; start: number; end: number }[]) =>
  '```json\n' +
  JSON.stringify({ sections: sections.map((section) => ({ id: section.id, title: section.title, summary: 'x', ranges: [{ path: 'a.go', start: section.start, end: section.end }] })) }) +
  '\n```'

const setUp = async (state: Partial<ReviewState>, busy = false) => {
  const reviewFile = path.join(await mkdtemp(path.join(tmpdir(), 'after-order-')), 'review.json')
  const target = { cwd: '/home/u/repo', worktree: '/home/u/repo', sessionId: 's', started: true }
  const cycle = { number: 1, headSha: 'old', startedAt: 't', sections: null, lineKeys: {}, comments: [], sentAt: null, finishedAt: null, summary: null, replies: [] }
  await writeFile(reviewFile, JSON.stringify({ ...emptyReview(), target, cycles: [cycle], revision: 2, ...state }))
  const started: RunRequest[] = []
  const logged: Record<string, unknown>[] = []
  const deps: AfterOrderDeps = {
    reviewFile,
    label: 'o/r#1',
    isBusy: () => busy,
    startRepair: (request) => {
      started.push(request)
      return { ...run, id: 'repair-1', status: 'running', finishedAt: null }
    },
    serialized: (_key, work) => work(),
    loadPr: async () => ({ headSha: 'new', files: [{ path: 'a.go', patch }], viewed: {} }),
    orderEntry: async () => ({ typesFirst: false, cycle: 1, pendingFiles: 1, pendingLines: 4 }),
    recordOrder: async (entry) => logged.push(entry),
  }
  const saved = async () => JSON.parse(await readFile(reviewFile, 'utf8')) as ReviewState
  return { deps, started, logged, saved }
}

describe('what the server does when an order run ends', () => {
  it('writes the steps into the open cycle at the current commit and logs the outcome', async () => {
    const { deps, logged, saved } = await setUp({})
    const outcome = await afterOrderRun(run, plan({ id: 's1', title: 'One', start: 2, end: 3 }, { id: 's2', title: 'Two', start: 4, end: 5 }), 'repair', deps)
    expect(outcome).toContain('order applied: 2 steps')
    const state = await saved()
    expect(state.cycles[0].sections?.map((section) => section.title)).toEqual(['One', 'Two'])
    expect(state.cycles[0].headSha).toBe('new')
    expect(state.handledRuns).toContain('order-1')
    expect(state.revision).toBe(3)
    expect(logged[0]).toMatchObject({ id: 'order-1', status: 'done', sections: 2, appliedBy: 'server', durationMs: 60000 })
  })

  it('does nothing when the page already applied that run', async () => {
    const { deps, logged, saved } = await setUp({ handledRuns: ['order-1'] })
    expect(await afterOrderRun(run, plan({ id: 's1', title: 'One', start: 2, end: 5 }), null, deps)).toContain('not applied')
    expect((await saved()).cycles[0].sections).toBeNull()
    expect(logged).toEqual([])
  })

  it('leaves a broken answer for the page to report', async () => {
    const { deps, saved } = await setUp({})
    await expect(afterOrderRun(run, 'no plan here', null, deps)).rejects.toThrow()
    expect((await saved()).handledRuns).toEqual([])
  })
})
