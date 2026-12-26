import { expect, test } from 'vitest'
import type { ClaudeRun, QueuedClaudeRun } from '../../api'
import { updateState } from './stackUpdateState'

const run = (over: Partial<ClaudeRun>): ClaudeRun => ({ id: 'r1', kind: 'restack', status: 'running', startedAt: '2026-12-17T15:00:00Z', finishedAt: null, sessionId: 's', result: null, events: [], ...over })
const waits: QueuedClaudeRun = { kind: 'restack', queuedAt: '2026-12-17T15:00:00Z', waitingOnKind: 'chat' }
const answer = (results: object[]) => `Done.\n${JSON.stringify({ results })}`

test('before a click, an update that already waits or runs is said; an old finished one is not', () => {
  expect(updateState({ sent: null, run: null, queued: null })).toEqual({ at: 'ready' })
  expect(updateState({ sent: null, run: run({ kind: 'chat' }), queued: waits })).toEqual({ at: 'waiting', on: 'Your message', since: waits.queuedAt })
  expect(updateState({ sent: null, run: run({}), queued: null })).toEqual({ at: 'running', since: '2026-12-17T15:00:00Z' })
  expect(updateState({ sent: null, run: run({ status: 'done', result: answer([]) }), queued: null })).toEqual({ at: 'ready' })
})

test('a click on a busy session waits for its run, by name', () => {
  const sent = { at: '2026-12-17T15:01:00Z', runId: null, sawQueue: false }
  expect(updateState({ sent, run: run({ kind: 'merge-fix', startedAt: '2026-12-17T14:53:00Z' }), queued: waits })).toEqual({ at: 'waiting', on: 'Your message', since: waits.queuedAt })
  expect(updateState({ sent, run: run({ kind: 'merge-fix' }), queued: { ...waits, waitingOnKind: 'merge-fix' } })).toMatchObject({ at: 'waiting', on: 'Bring in the newest master' })
  expect(updateState({ sent, run: run({ kind: 'chat', status: 'done' }), queued: { ...waits, skipped: 'The chat run it waited for ended with an error.' } })).toEqual({ at: 'failed', text: 'The chat run it waited for ended with an error.' })
})

test('the run it started is followed to its end; an older restack is not taken for it', () => {
  const sent = { at: '2026-12-17T15:01:00Z', runId: 'r2', sawQueue: false }
  expect(updateState({ sent, run: run({ id: 'r1', status: 'done', result: answer([]) }), queued: null })).toEqual({ at: 'sending' })
  expect(updateState({ sent, run: run({ id: 'r2' }), queued: null })).toEqual({ at: 'running', since: '2026-12-17T15:00:00Z' })
  const done = answer([{ pr: 14738, status: 'restacked', note: '' }, { pr: 14739, status: 'conflict', note: 'go.mod' }])
  expect(updateState({ sent, run: run({ id: 'r2', status: 'done', result: done }), queued: null })).toEqual({ at: 'done', text: '#14738 updated and pushed. #14739 stopped on a conflict: go.mod.', good: false })
  expect(updateState({ sent, run: run({ id: 'r2', status: 'done', result: answer([{ pr: 14738, status: 'restacked', note: '' }]) }), queued: null })).toEqual({ at: 'done', text: '#14738 updated and pushed.', good: true })
  expect(updateState({ sent, run: run({ id: 'r2', status: 'done', result: 'All fine' }), queued: null })).toEqual({ at: 'done', text: 'All fine', good: true })
  expect(updateState({ sent, run: run({ id: 'r2', status: 'error', result: 'ssh: connect to host dev-vm\nmore' }), queued: null })).toEqual({ at: 'failed', text: 'ssh: connect to host dev-vm' })
})

test('a queued update is followed into the run that starts after the click', () => {
  const sent = { at: '2026-12-17T15:01:00Z', runId: null, sawQueue: true }
  expect(updateState({ sent, run: run({ id: 'r3', startedAt: '2026-12-17T15:05:00Z' }), queued: null })).toEqual({ at: 'running', since: '2026-12-17T15:05:00Z' })
  expect(updateState({ sent: { ...sent, sawQueue: false }, run: run({ kind: 'chat' }), queued: null })).toEqual({ at: 'sending' })
  expect(updateState({ sent, run: run({ kind: 'chat', status: 'done' }), queued: null })).toEqual({ at: 'failed', text: 'The update no longer waits and did not start. Press Update again.' })
})
