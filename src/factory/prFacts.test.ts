import { describe, expect, it } from 'vitest'
import type { TimelineItem } from '../lib/timeline'
import { emptyReview, type ReviewCycle, type ReviewState } from '../review/types'
import { changeRequesters, type PrFactsInput, prFactsOf, unreadReplies, withRepliesRead } from './prFacts'
import { prState } from './prState'
import { STOPPED_BY_YOU } from './runText'

const comment = { id: 1, sectionId: null, path: 'a.go', lineKey: 'k', lineLabel: 'line 1', excerpt: 'x', text: 'fix this', createdAt: '2026-01-01T00:00:00Z' }
const cycle = (number: number, over: Partial<ReviewCycle> = {}): ReviewCycle => ({ number, headSha: 'a', startedAt: '', sections: null, lineKeys: {}, comments: [], sentAt: null, finishedAt: null, summary: null, replies: [], ...over })
const done = (number: number, status: 'done' | 'question', over: Partial<ReviewCycle> = {}) => cycle(number, { comments: [comment], sentAt: 's', finishedAt: 'f', replies: [{ id: 1, status, text: '' }], ...over })
const target = { cwd: '/r', worktree: '/r', sessionId: 's', started: true }
const review = (over: Partial<ReviewState> = {}): ReviewState => ({ ...emptyReview(), target, ...over })
const step = { id: 's1', parentId: null, title: 'T', why: '', changedSinceLastCycle: false, keys: { 'a.go': ['k'] } }
const run = (kind: string, status: 'running' | 'done' | 'error', result: string | null = null) => ({ id: 'r1', kind, status, startedAt: '2026-01-01T00:00:00Z', result, events: [{ t: 'tool' }] })
const input = (over: Partial<PrFactsInput> = {}): PrFactsInput => ({
  pr: { state: 'open', headSha: 'a', author: { login: 'alex' }, checks: 'SUCCESS', mine: true },
  review: review(),
  run: null,
  now: Date.parse('2026-01-01T00:04:00Z'),
  merge: null,
  timeline: [],
  step: null,
  allViewed: false,
  openParent: null,
  next: null,
  ...over,
})
const stateOf = (over: Partial<PrFactsInput>) => prState(prFactsOf(input(over))).id

describe('what the page knows about a PR', () => {
  it.each([
    ['needs-session', { review: emptyReview(), sessionWanted: 'two sessions' }],
    ['no-order', { review: emptyReview() }],
    ['in-review', { review: emptyReview(), pr: { state: 'open', headSha: 'a', author: { login: 'dana' }, mine: false } }],
    ['no-order', {}],
    ['in-review', { review: review({ cycles: [cycle(1, { sections: [step] })] }), step: { at: 1, of: 1, viewed: 0 } }],
    ['ready-to-send', { review: review({ cycles: [cycle(1, { comments: [comment] })] }) }],
    ['working', { run: run('review', 'running') }],
    ['ordering', { run: run('order', 'running') }],
    ['no-order', { run: run('ask:3', 'running') }],
    ['no-order', { run: run('chat', 'error', STOPPED_BY_YOU) }],
    ['run-stopped', { run: run('review', 'error', 'The app server stopped while Claude was working, so …') }],
    ['run-failed', { run: run('review', 'error', 'boom') }],
    ['no-order', { run: run('chat', 'error', 'boom'), seenRuns: ['r1'] }],
    ['order-failed', { run: run('order', 'error', 'no json') }],
    ['session-busy', { run: run('order', 'error', 'Session ID 1-2 is already in use.') }],
    ['question', { review: review({ cycles: [done(1, 'question')] }) }],
    ['replies', { review: review({ cycles: [done(1, 'done')] }) }],
    ['held', { review: review({ cycles: [cycle(1, { comments: [comment], held: { reason: 'busy', since: '', by: 'check' } })] }) }],
    ['changed', { review: review({ approval: { sha: 'b', fingerprint: 'f', at: '' } }) }],
    ['approved', { review: review({ approval: { sha: 'b', fingerprint: 'f', at: '' } }), hubApproved: true }],
    ['merging', { review: review({ approval: { sha: 'a', fingerprint: 'f', at: '' } }), merge: { state: 'queued', note: '' }, run: run('chat', 'error', 'boom') }],
    ['checks-failed', { pr: { state: 'open', headSha: 'a', author: { login: 'alex' }, checks: 'FAILURE' } }],
    // The app merged it a moment ago: the page says so before GitHub does, and an old failed order no longer stands in front of the merge.
    ['merged', { merge: { state: 'merged', note: '' } }],
    ['merging', { review: review({ approval: { sha: 'a', fingerprint: 'f', at: '' } }), merge: { state: 'queued', note: 'waits for checks' }, orderError: 'A section range has no file path.' }],
    ['approved', { review: review({ approval: { sha: 'b', fingerprint: 'f', at: '' } }), hubApproved: true, orderError: 'A section range has no file path.' }],
  ] as [string, Partial<PrFactsInput>][])('%s', (id, over) => {
    expect(stateOf(over)).toBe(id)
  })

  it('counts a turn in minutes and tool calls', () => {
    expect(prState(prFactsOf(input({ run: run('review', 'running') }))).sub).toBe('4 min · 1 action')
  })

  it('only the last word of each teammate blocks the merge', () => {
    const said = (login: string, state: string): TimelineItem => ({ kind: 'review', id: 1, author: { login, avatarUrl: '' }, createdAt: '', state: state as 'APPROVED', bodyHtml: '', url: '', threads: [] })
    expect(changeRequesters([said('dana', 'CHANGES_REQUESTED'), said('dana', 'COMMENTED'), said('sam', 'CHANGES_REQUESTED'), said('sam', 'APPROVED'), said('alex', 'CHANGES_REQUESTED')], 'alex')).toEqual(['dana'])
  })

  it('old answered cycles do not come back as unread, new ones wait to be read', () => {
    expect(unreadReplies(review({ cycles: [done(1, 'done'), cycle(2)] }))).toBeNull()
    const fresh = review({ cycles: [done(1, 'done', { repliesRead: false }), cycle(2)] })
    expect(unreadReplies(fresh)).toEqual({ done: 1, total: 1 })
    expect(unreadReplies(withRepliesRead(fresh))).toBeNull()
  })
})

describe('a parent merged under the PR', () => {
  const parentMerged = { pr: 'Part 2', parent: 'Part 1', parentNumber: 1, base: 'master' }
  it('comes before the review, and says that Claude updates it while that runs here', () => {
    expect(stateOf({ parentMerged, review: review({ cycles: [cycle(1, { sections: [step] })] }), step: { at: 1, of: 1, viewed: 0 } })).toBe('parent-merged')
    expect(prState(prFactsOf(input({ parentMerged, run: run('restack', 'running') }))).label).toBe('Claude updates this PR to master')
  })
})
