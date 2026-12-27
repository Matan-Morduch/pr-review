import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { jobPrompt, laneOf } from './jobs'
import { linesOf, type PreviewJob, type PreviewTest } from './previewTest'
import { lengthWords, videoRequest, videosOf, videosShown, videosStartNow } from './previewVideos'

const NOW = Date.parse('2026-12-27T12:00:00.000Z')
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()
const HEAD = 'a'.repeat(40)
const test = (over: Partial<PreviewTest> = {}): PreviewTest => ({ pr: 'anchor-g/mono#1', repo: 'anchor-g/mono', number: 1, ticket: 'ANCR-1', prTicket: 'ANCR-2', title: 'F1', url: 'https://pr-1.preview.anchor-hq.io', branch: 'f1', mine: true, machine: 'box', phase: 'testing', checks: [], waitingSince: null, testedSha: HEAD, runs: ['r1'], added: [], removed: [], notBug: [], fixes: [], startedAt: ago(60), ...over })
const run = (passed = true, over: Partial<PreviewJob> = {}): PreviewJob => ({ id: 'r1', kind: 'preview-test', state: 'done', createdAt: ago(40), finishedAt: ago(5), input: { sha: HEAD }, result: { passed: 1, failed: 0, cases: [{ id: 'TC-001', title: 'Send invite works', passed }], bugs: [] }, ...over })
const RESULT = { videos: [{ kind: 'new', file: 'flag-on.mp4', title: 'Invites', seconds: 95, problem: '' }, { kind: 'off', file: 'flag-off.mp4', title: 'As before', seconds: 41, problem: 'Delete is gone' }], note: '' }
const video = (over: Partial<PreviewJob> = {}): PreviewJob => ({ id: 'v1', kind: 'preview-video', state: 'done', createdAt: ago(4), finishedAt: ago(1), input: { sha: HEAD }, result: RESULT, ...over })
const FILES = ['flag-on.mp4', 'flag-off.mp4']

describe('when the videos start by themselves', () => {
  const now = (one: PreviewTest, jobs: PreviewJob[], when = NOW) => videosStartNow(one, jobs, linesOf(one, jobs), when)
  it('starts them once, right after a test in which every line passed', () => {
    expect(now(test(), [run()])).toBe(true)
    expect(now(test({ videos: { job: 'v1', sha: HEAD } }), [run()])).toBe(false)
    expect(now(test({ videos: { job: 'v0', sha: 'older' } }), [run()])).toBe(true)
  })
  it('does not start them with a bug, during a test, after Stop, or for a test of long ago', () => {
    expect(now(test(), [run(false)])).toBe(false)
    expect(now(test(), [run(true, { state: 'running', finishedAt: null, result: null })])).toBe(false)
    expect(now(test({ phase: 'stopped' }), [run()])).toBe(false)
    expect(now(test(), [run()], NOW + 2 * 60 * 60_000)).toBe(false)
  })
})

describe('what the page shows', () => {
  it('offers them after a test, also one with bugs, but not while it works', () => {
    expect(videosShown(test(), null, [], false)).toEqual({ state: 'offer' })
    expect(videosShown(test(), null, [], true)).toBeNull()
    expect(videosShown(test({ phase: 'blocked' }), null, [], false)).toBeNull()
  })
  it('shows both videos, with what looked broken', () => {
    expect(videosShown(test(), video(), FILES, false)).toMatchObject({ state: 'done', stale: false, videos: [{ kind: 'new', seconds: 95, problem: '' }, { kind: 'off', problem: 'Delete is gone' }] })
    expect(videosShown(test({ testedSha: 'b' }), video(), FILES, false)).toMatchObject({ stale: true })
  })
  it('leaves out a video that did not come back, and a name that is not a file', () => {
    expect(videosOf(RESULT, ['flag-on.mp4'])).toHaveLength(1)
    expect(videosOf({ videos: [{ kind: 'new', file: '../x.mp4' }, null, { kind: 'other', file: 'flag-on.mp4' }] }, ['../x.mp4', 'flag-on.mp4'])).toEqual([])
  })
  it('says why there are none, and offers them again after your Stop', () => {
    expect(videosShown(test(), video({ result: { videos: [], note: 'The preview did not load' } }), [], false)).toEqual({ state: 'failed', job: 'v1', note: 'The preview did not load' })
    expect(videosShown(test(), video({ state: 'failed', stopped: true, result: null }), [], false)).toEqual({ state: 'offer' })
    expect(videosShown(test(), video({ state: 'running', result: null }), [], false)).toEqual({ state: 'making', job: 'v1' })
  })
  it('writes the length as minutes and seconds', () => {
    expect([lengthWords(95), lengthWords(41), lengthWords(0)]).toEqual(['1:35', '0:41', ''])
  })
})

describe('what Claude is told', () => {
  const request = videoRequest(test(), linesOf(test(), [run()]))
  const prompt = jobPrompt({ ticket: 'ANCR-1', kind: 'preview-video', input: { ...request.input, videoTool: '/home/x/.pr-review/preview-video.cjs', voice: 'no' } }, {} as never)
  it('goes on in the session of the test, never beside it', () => {
    expect(laneOf(request as never)).toBe('preview:anchor-g/mono#1')
  })
  it('asks for both videos, sets the flag in its own browser only, and names the recorder', () => {
    for (const part of ['flag-on.mp4', 'flag-off.mp4', '/home/x/.pr-review/preview-video.cjs', 'never open or close the flag itself for the videos', 'TC-001: Send invite works (passed)', 'captions only', 'Never merge']) expect(prompt).toContain(part)
  })
})

describe('the recorder', () => {
  const { retime, problemsOf } = createRequire(import.meta.url)('../../tools/preview-video.cjs')
  it('keeps a step at its own speed and plays a long wait faster', () => {
    const time = retime([{ start: 1000, end: 5000, voice: 3500 }, { start: 5000, end: 25000, voice: 2000 }])
    expect(time.marks).toEqual([0, 4000])
    expect(time.total).toBe(9000)
    expect([time.map(1000), time.map(3000), time.map(15000), time.map(25000)]).toEqual([0, 2000, 6500, 9000])
  })
  it('refuses a sentence too long for the caption', () => {
    const story = { page: {}, out: 'a.mp4', title: 'x', beats: [{ say: 'ok' }, { say: 'x'.repeat(221) }] }
    expect(problemsOf(story)).toContain('beat 2')
    expect(problemsOf({ ...story, beats: [{ say: 'ok' }] })).toBeNull()
  })
})
