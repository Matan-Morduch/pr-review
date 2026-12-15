import { expect, test } from 'vitest'
import { closeRowsOf, type CloseRun, fixedTargetOf, flagFactsOf, NO_FACTS, outcomeLabel, outcomesOf, targetState } from './closeSheet'
import { flagNamesIn } from '../work/closing'
import { failedRows, LOST, nextRow, retried, withoutLost } from './rowRun'
import { emptyWork } from '../work/work'

const item = { ticket: 'AB-1', kind: 'feature' as const, tickets: [{ id: 'AB-1', title: 'One', state: 'In Review', stateType: 'started', url: '', bug: false }, { id: 'AB-2', title: 'Copy', state: 'Todo', stateType: 'unstarted', url: '', bug: false }, { id: 'AB-3', title: 'Old', state: 'Done', stateType: 'completed', url: '', bug: false }] }
const run = (results: CloseRun['results']): CloseRun => ({ key: 'k', item: 'feature:AB-1', outcome: 'fixed', rows: ['move', 'cancel:AB-2', 'archive'], results, running: false, at: '' })
const done = { state: 'done' as const, note: '' }
const failed = { state: 'failed' as const, note: 'Linear timed out' }

test('one row per write, and canceling a sub-ticket is never picked for you', () => {
  expect(closeRowsOf(item, null, { name: 'In Review', type: 'started' }, 'fixed').map((row) => [row.label, row.on])).toEqual([
    ['Move AB-1 to Done', true],
    ['Cancel AB-2', false],
    ['Archive the item', true],
  ])
  expect(closeRowsOf(item, null, { name: 'In Review', type: 'started' }, 'not-a-bug')[0].label).toBe('Move AB-1 to Canceled')
  expect(closeRowsOf(item, null, { name: 'Done', type: 'completed' }, 'fixed').map((row) => row.id)).toEqual(['cancel:AB-2', 'archive'])
})

test('a fixed bug moves where its check on demo said, like the move Autopilot offers', () => {
  const check = (over: object) => ({ kind: 'verify', state: 'done', finishedAt: '2026-12-10T10:00:00Z', input: { bugs: 'AB-9' }, result: { fixed: true, canMove: [{ ticket: 'AB-9', to: 'Ready for QA' }] }, ...over })
  expect(fixedTargetOf([check({})], 'AB-9')).toBe('Ready for QA')
  expect(fixedTargetOf([check({}), check({ result: { fixed: true, canMove: [{ ticket: 'AB-9', to: 'Done' }] } })], 'AB-9')).toBe('Done')
  expect(fixedTargetOf([check({ result: { fixed: false, canMove: [{ ticket: 'AB-9', to: 'Ready for QA' }] } })], 'AB-9')).toBeUndefined()
  expect(fixedTargetOf([check({ kind: 'fix' })], 'AB-9')).toBeUndefined()
  expect(fixedTargetOf([check({})], 'AB-8')).toBeUndefined()
  const bug = { ticket: 'AB-9', kind: 'bug' as const, tickets: [] }
  expect(closeRowsOf(bug, null, { name: 'In Review', type: 'started' }, 'fixed', { ...NO_FACTS, fixedTo: 'Ready for QA' })[0].label).toBe('Move AB-9 to Ready for QA')
  expect(closeRowsOf(bug, null, { name: 'In Review', type: 'started' }, 'wont-do', { ...NO_FACTS, fixedTo: 'Ready for QA' })[0].label).toBe('Move AB-9 to Canceled')
  expect(closeRowsOf(bug, null, { name: 'Ready for QA', type: 'started' }, 'fixed', { ...NO_FACTS, fixedTo: 'Ready for QA' }).map((row) => row.id)).toEqual(['archive'])
  // QA is testing it: the sheet does not pull it back to the start of their queue.
  expect(closeRowsOf(bug, null, { name: 'In QA', type: 'started' }, 'fixed', { ...NO_FACTS, fixedTo: 'Ready for QA' }).map((row) => row.id)).toEqual(['archive'])
  expect(closeRowsOf(bug, null, { name: 'QA Failed', type: 'started' }, 'fixed', { ...NO_FACTS, fixedTo: 'Ready for QA' }).map((row) => row.id)).toEqual(['move', 'archive'])
  expect(targetState('fixed')).toBe('Done')
})

test('an alert has its reply, until it was sent', () => {
  const alert = { ...emptyWork('w-aaaaaaaa', 'alert', 'vm', ''), links: [{ url: 'https://x.slack.com/archives/C1/p1', kind: 'slack' as const, addedAt: '', sentAt: null }] }
  const bug = { ...item, kind: 'bug' as const, ticket: null }
  expect(closeRowsOf(bug, alert, null, 'fixed')[0]).toMatchObject({ id: 'reply', on: false })
  expect(closeRowsOf(bug, { ...alert, replySentAt: 'x' }, null, 'fixed').map((row) => row.id)).toEqual(['archive'])
})

test('a failed row does not stop the others, but the archive waits for it', () => {
  expect(nextRow(run({}))).toBe('move')
  expect(nextRow(run({ move: failed }))).toBe('cancel:AB-2')
  expect(nextRow(run({ move: failed, 'cancel:AB-2': done }))).toBeNull()
  expect(nextRow(run({ move: done, 'cancel:AB-2': done }))).toBe('archive')
})

test('a retry runs only what failed', () => {
  const again = retried(run({ move: failed, 'cancel:AB-2': done }))
  expect(failedRows(again)).toEqual([])
  expect(nextRow(again)).toBe('move')
  expect(nextRow({ ...again, results: { ...again.results, move: done } })).toBe('archive')
})

test('flags and data repairs are yours to tick, and keep what you ticked', () => {
  const prs = [{ number: 7, title: 'Backfill the routing numbers', merged: true, open: false, devTested: false }, { number: 8, title: 'Round fees', merged: true, open: false, devTested: true }]
  const rows = closeRowsOf(item, null, null, 'fixed', { flags: ['NEW_PAYOUT_FORM'], prs, ticks: ['repair:7'] })
  expect(rows.filter((row) => /flag|repair/.test(row.id)).map((row) => [row.id, row.on])).toEqual([['flag:NEW_PAYOUT_FORM', false], ['repair:7', true]])
  expect(closeRowsOf(item, null, null, 'wont-do', { flags: ['NEW_PAYOUT_FORM'], prs, ticks: [] }).some((row) => /flag|repair/.test(row.id))).toBe(false)
})

test('rows that need each other stop at the first failure', () => {
  const hand = { rows: ['ticket', 'assign', 'dm'], inOrder: true }
  expect(nextRow({ ...hand, results: { ticket: failed } })).toBeNull()
  expect(nextRow({ ...hand, results: { ticket: done } })).toBe('assign')
})

test('a row that was running when the app stopped is not repeated by itself', () => {
  const lost = withoutLost(run({ move: { state: 'running', note: '' } }), false)
  expect(lost.results.move).toEqual({ state: 'failed', note: LOST })
  expect(withoutLost(run({ move: { state: 'running', note: '' } }), true).running).toBe(true)
})

test('only a bug can end as "not a bug"; a task, idea or feature ends done', () => {
  expect(outcomesOf('bug').map((choice) => choice.label)).toEqual(['Fixed', 'Not a bug', "Won't do"])
  expect(outcomesOf('task')).toEqual([{ value: 'fixed', label: 'Done' }, { value: 'wont-do', label: "Won't do" }])
  expect(outcomesOf('idea').map((choice) => choice.label)).toEqual(['Done', "Won't do"])
  expect(outcomeLabel('fixed', 'feature')).toBe('Done')
  expect(outcomeLabel('fixed', 'bug')).toBe('Fixed')
})

test('the sheet asks only about flags the merged code registers, and says when it found none', () => {
  // ANCR-8724: Claude named the flag it first built, the error code the fix stops answering, and a CI secret.
  const said = ['I first built the fix behind a flag, `REUSE_OLDEST_ADHOC_RELATIONSHIP`. Your review on #14169 dropped it.', 'Before the fix this answered MULTIPLE_ADHOC_RELATIONSHIPS.', 'signed in with the standing DEVTEST_VENDOR_EMAIL secret']
  const none = flagFactsOf(flagNamesIn(said), { REUSE_OLDEST_ADHOC_RELATIONSHIP: false, MULTIPLE_ADHOC_RELATIONSHIPS: false, DEVTEST_VENDOR_EMAIL: false })
  expect(none).toEqual({ flags: [], flagNote: 'No feature flag found in the code on master' })
  const bug = { ticket: 'AB-9', kind: 'bug' as const, tickets: [] }
  expect(closeRowsOf(bug, null, { name: 'In Progress', type: 'started' }, 'fixed', { ...NO_FACTS, flags: none.flags }).map((row) => row.label)).toEqual(['Move AB-9 to Done', 'Archive the item'])
  expect(flagFactsOf(['MULTIPLE_ADHOC_RELATIONSHIPS', 'NEW_PAYOUT_FORM'], { MULTIPLE_ADHOC_RELATIONSHIPS: false, NEW_PAYOUT_FORM: true })).toEqual({ flags: ['NEW_PAYOUT_FORM'], flagNote: '' })
  expect(flagFactsOf(['MULTIPLE_ADHOC_RELATIONSHIPS'], null)).toEqual({ flags: [], flagNote: 'No flag found · the code on master could not be checked' })
  expect(flagFactsOf([], null)).toEqual({ flags: [], flagNote: 'No feature flag found in the code on master' })
})
