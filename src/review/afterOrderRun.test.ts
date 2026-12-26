import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { type AfterOrderDeps, afterOrderRun } from '../../server/afterOrder'
import type { RunRequest, RunView } from '../../server/claude'
import { type PlaceDeps, placeNewLines } from '../../server/placeOrder'
import { mayPlace, withOrderUndone } from './orderUndo'
import { emptyReview, type ReviewState } from './types'

const patch = ['@@ -1,1 +1,5 @@', ' package a', '+func One() {', '+}', '+func Two() {', '+}'].join('\n')
const run: RunView = { id: 'order-1', kind: 'order', status: 'done', startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T00:01:00Z', sessionId: 's', result: null, events: [] }
const plan = (...sections: { id: string; title: string; start: number; end: number }[]) =>
  '```json\n' +
  JSON.stringify({ sections: sections.map((section) => ({ id: section.id, title: section.title, summary: 'x', ranges: [{ path: 'a.go', start: section.start, end: section.end }] })) }) +
  '\n```'

const setUp = async (state: Partial<ReviewState>, busy = false, prState = 'open') => {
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
    loadPr: async () => ({ state: prState, headSha: 'new', files: [{ path: 'a.go', patch }], viewed: {} }),
    orderEntry: async () => ({ typesFirst: false, cycle: 1, pendingFiles: 1, pendingLines: 4 }),
    recordOrder: async (entry) => logged.push(entry),
  }
  const saved = async () => JSON.parse(await readFile(reviewFile, 'utf8')) as ReviewState
  return { deps, started, logged, saved }
}

describe('what the server does when an order run ends', () => {
  it('repairs nothing on a PR that merged meanwhile', async () => {
    const messy = plan({ id: 's1', title: 'One', start: 2, end: 2 })
    const open = await setUp({})
    await afterOrderRun(run, messy, null, open.deps)
    const merged = await setUp({}, false, 'merged')
    expect(await afterOrderRun(run, messy, null, merged.deps)).toContain('no repair: the PR is merged')
    expect([open.started.length, merged.started.length]).toEqual([1, 0])
  })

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

  it('an order the app made by itself keeps what it replaced, and can be undone', async () => {
    const before = { id: 's1', parentId: null, title: 'Before', why: '', changedSinceLastCycle: false, keys: { 'a.go': ['k'] } }
    const { deps, saved } = await setUp({})
    const first = (await saved()).cycles[0]
    const notes: [string, number][] = []
    const auto: AfterOrderDeps = { ...deps, orderEntry: async () => ({ startedBy: 'server', cycle: 1 }), note: (text, cycle) => notes.push([text, cycle]) }
    await writeFile(deps.reviewFile, JSON.stringify({ ...(await saved()), cycles: [{ ...first, sections: [before], lineKeys: { 'a.go': ['k'] } }] }))
    await afterOrderRun(run, plan({ id: 's1', title: 'One', start: 2, end: 5 }), null, auto)
    const applied = await saved()
    expect(applied.cycles[0].before).toMatchObject({ headSha: 'old', sections: [{ title: 'Before' }] })
    expect(notes).toEqual([['New lines placed after your review', 1]])
    const undone = withOrderUndone(applied, 1)
    if (typeof undone === 'string') throw new Error(undone)
    expect(undone.cycles[0]).toMatchObject({ headSha: 'old', orderUndoneAt: 'new', sections: [{ title: 'Before' }] })
    expect(undone.cycles[0].before).toBeUndefined()
    expect(mayPlace(undone, 'new')).toEqual({ place: false, why: 'you undid it for this commit' })
    expect(mayPlace(undone, 'newer')).toEqual({ place: true })
    expect(withOrderUndone(undone, 1)).toBe('The steps were changed again since')
  })

  it('an order you asked for has nothing to undo and is no news', async () => {
    const notes: string[] = []
    const { deps, saved } = await setUp({})
    await afterOrderRun(run, plan({ id: 's1', title: 'One', start: 2, end: 5 }), 'repair', { ...deps, note: (text) => notes.push(text) })
    expect((await saved()).cycles[0].before).toBeUndefined()
    expect(notes).toEqual([])
  })
})

describe('new commits under an order you are reading', () => {
  const steps = [{ id: 's1', parentId: null, title: 'One', why: '', changedSinceLastCycle: false, keys: { 'a.go': ['x'] } }]
  const place = async (state: Partial<ReviewState>, over: Partial<PlaceDeps> = {}) => {
    const { deps, saved } = await setUp(state)
    const started: RunRequest[] = []
    const logged: Record<string, unknown>[] = []
    const outcome = await placeNewLines({
      reviewFile: deps.reviewFile,
      label: 'o/r#1',
      isBusy: () => false,
      serialized: deps.serialized,
      loadPr: async () => ({ title: 'T', state: 'open', baseRef: 'm', headRef: 'b', headSha: 'new', files: [{ path: 'a.go', patch }], viewed: {} }),
      readSkill: async () => ({ text: 'SKILL', typesFirst: null }),
      lastTypesFirst: async () => false,
      startRun: (request) => (started.push(request), { ...run, status: 'running' as const }),
      recordOrder: async (entry) => logged.push(entry),
      ...over,
    })
    return { outcome, started, logged, saved }
  }
  const reading = (over = {}) => ({ cycles: [{ number: 1, headSha: 'old', startedAt: 't', sections: steps, lineKeys: {}, comments: [], sentAt: null, finishedAt: null, summary: null, replies: [], ...over }] })

  it('asks Claude to place only them, and logs it as its own work', async () => {
    const { outcome, started, logged } = await place(reading())
    expect(outcome).toBe('started')
    expect(started[0].prompt).toContain('Keep that order and place only the new lines into it')
    expect(logged[0]).toMatchObject({ mode: 'place', startedBy: 'server', cycle: 1 })
  })

  it('starts nothing when Claude is busy, waits for an answer, or there is no order', async () => {
    expect((await place(reading(), { isBusy: () => true })).outcome).toBe('busy')
    expect((await place({})).outcome).toBe('no order')
    expect((await place(reading({ headSha: 'new' }))).outcome).toBe('up to date')
    expect((await place(reading({ orderUndoneAt: 'new' }))).started).toEqual([])
  })

  it('keeps the order without a run when nothing is left to place', async () => {
    const { outcome, started, saved } = await place(reading(), { loadPr: async () => ({ title: 'T', state: 'open', baseRef: 'm', headRef: 'b', headSha: 'new', files: [], viewed: {} }) })
    expect([outcome, started.length]).toEqual(['kept', 0])
    expect((await saved()).cycles[0].headSha).toBe('new')
  })
})
