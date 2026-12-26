import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { RunRequest, RunView } from '../../server/claude'
import { prepareReview, type PrepareDeps } from '../../server/prepareReview'
import type { SessionPick } from './sessionPick'
import { emptyReview, type ReviewState, type ReviewTarget } from './types'

const session = (id: string, started: boolean): ReviewTarget => ({ cwd: '/home/u/repo', worktree: '/home/u/repo', sessionId: `${id}0000000-0000-4000-8000-000000000000`, started })
const run: RunView = { id: 'order-1', kind: 'order', status: 'running', startedAt: '2026-01-01T00:01:00Z', finishedAt: null, sessionId: 's', result: null, events: [] }

const setUp = async (over: Partial<PrepareDeps> & { state?: Partial<ReviewState>; head?: string; prState?: string; pickAnswer?: SessionPick } = {}) => {
  const { state = {}, head = 'sha1', prState = 'open', pickAnswer = { ask: 'no session', fresh: true }, ...deps } = over
  const reviewFile = path.join(await mkdtemp(path.join(tmpdir(), 'prepare-')), 'review.json')
  await writeFile(reviewFile, JSON.stringify({ ...emptyReview(), ...state, revision: 4 }))
  const started: RunRequest[] = []
  const logged: Record<string, unknown>[] = []
  const pinned: string[] = []
  const all: PrepareDeps = {
    reviewFile,
    label: 'o/r#1',
    isBusy: () => false,
    serialized: (_key, work) => work(),
    loadPr: async () => ({ title: 'T', state: prState, baseRef: 'master', headRef: 'b', headSha: head, files: [{ path: 'a.go', patch: '@@ -1,1 +1,2 @@\n one\n+two' }], viewed: {} }),
    orderedShas: async () => logged.map((entry) => String(entry.headSha)),
    pick: async () => pickAnswer,
    startSession: async () => session('1', false),
    pinMachine: async () => pinned.push('pinned'),
    typesFirst: async () => false,
    readSkill: async () => ({ text: 'SKILL', typesFirst: null }),
    stackedBranches: async () => ['b2'],
    startRun: (request) => {
      started.push(request)
      return run
    },
    recordOrder: async (entry) => logged.push(entry),
    ...deps,
  }
  return { prepare: () => prepareReview('sha1', all), started, logged, pinned, saved: async () => JSON.parse(await readFile(reviewFile, 'utf8')) as ReviewState }
}

describe('preparing a review before you open it', () => {
  it('gives the PR a session, opens the first cycle as the app and orders every changed line', async () => {
    const { prepare, started, logged, pinned, saved } = await setUp()
    expect(await prepare()).toBe(run)
    const state = await saved()
    expect(state.target).toEqual(session('1', false))
    expect(state.cycles).toMatchObject([{ number: 1, headSha: 'sha1', preparedBy: 'app', sections: null, comments: [] }])
    expect(pinned).toHaveLength(1)
    expect(started).toMatchObject([{ kind: 'order', path: '/home/u/repo', resume: false }])
    expect(started[0].prompt).toContain('a.go')
    expect(started[0].prompt).toContain('b2')
    expect(logged).toMatchObject([{ id: 'order-1', pr: 'o/r#1', cycle: 1, headSha: 'sha1', startedBy: 'server', prepared: true, pendingLines: 1 }])
  })

  it('takes the one free session of the folder', async () => {
    const { prepare, started } = await setUp({ pickAnswer: { use: session('2', true) }, startSession: async () => Promise.reject(new Error('must not start one')) })
    await prepare()
    expect(started[0]).toMatchObject({ sessionId: session('2', true).sessionId, resume: true })
  })

  it('leaves an unclear choice of the session to you', async () => {
    const { prepare, started, saved } = await setUp({ pickAnswer: { ask: 'This PR’s folder has 2 sessions' } })
    await expect(prepare()).rejects.toThrow('2 sessions')
    expect(started).toEqual([])
    expect((await saved()).target).toBeNull()
  })

  it('never runs twice for one commit', async () => {
    const { prepare, started } = await setUp()
    await prepare()
    await expect(prepare()).rejects.toThrow('prepared before')
    expect(started).toHaveLength(1)
  })

  it('waits while the new session is still a copy in the making', async () => {
    const { prepare, started, saved } = await setUp({ isBusy: () => true })
    expect(await prepare()).toBeNull()
    expect(started).toEqual([])
    expect((await saved()).cycles).toEqual([])
    expect((await saved()).target).not.toBeNull()
  })

  it('leaves what you began alone', async () => {
    const yours = { number: 1, headSha: 'sha1', startedAt: '', sections: null, lineKeys: {}, comments: [], sentAt: null, finishedAt: null, summary: null, replies: [] }
    const { prepare, started } = await setUp({ state: { target: session('1', true), cycles: [yours] } })
    await expect(prepare()).rejects.toThrow('You already began')
    expect(started).toEqual([])
  })

  it.each([
    [{ head: 'sha2' }, 'New commits'],
    [{ prState: 'merged' }, 'merged'],
  ])('starts nothing for %o', async (over, why) => {
    const { prepare, started, saved } = await setUp(over)
    await expect(prepare()).rejects.toThrow(why)
    expect(started).toEqual([])
    expect((await saved()).target).toBeNull()
  })
})
