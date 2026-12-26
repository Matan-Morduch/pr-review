import { describe, expect, it } from 'vitest'
import { holdRechecks, withCurrentHold } from './holds'
import { followUps, type Job } from './jobs'

const settings = { fullstack: null, slackChannel: null, readChannels: [], auto: true }
const at = (minute: number) => `2026-12-07T12:${String(minute).padStart(2, '0')}:00.000Z`
const check = (change: Partial<Job> = {}): Job => ({
  id: 'v1',
  ticket: 'SHOP-1',
  kind: 'verify',
  subject: '#7',
  input: { bugs: 'SHOP-2', pr: '7', sha: 'abc', hold: 'the frontend part' },
  state: 'done',
  by: 'app',
  createdAt: at(10),
  startedAt: at(10),
  finishedAt: at(15),
  result: { fixed: false, detail: 'still 0' },
  answer: '',
  seen: false,
  ...change,
})
const open = new Set(['SHOP-2', 'SHOP-3'])

describe('a failed check on demo of a bug with a hold', () => {
  it('starts no new fix while the hold is set, also when the hold came during the check', () => {
    expect(followUps(check(), settings, { 'SHOP-2': 'the frontend part' })).toEqual([])
    expect(followUps(check({ input: { bugs: 'SHOP-2', pr: '7' } }), settings, { 'SHOP-2': 'the frontend part' })).toEqual([])
  })

  it('starts a new fix when no hold is set, or only another bug has one', () => {
    expect(followUps(check({ input: { bugs: 'SHOP-2', pr: '7' } }), settings, { 'SHOP-3': 'later' }).map((next) => next.kind)).toEqual(['fix'])
  })

  it('starts no new fix from a check that ran with a hold, because it is checked again without it', () => {
    expect(followUps(check(), settings, {})).toEqual([])
  })
})

describe('the check after a hold ended', () => {
  const ended = { 'SHOP-2': at(30) }

  it('runs again, without the hold and with fresh tries, after a pass and after a failure', () => {
    const again = [{ kind: 'verify', subject: '#7', input: { bugs: 'SHOP-2', pr: '7', sha: 'abc' } }]
    expect(holdRechecks([check({ input: { ...check().input, rolloutTry: '3' } })], {}, ended, open)).toEqual(again)
    expect(holdRechecks([check({ result: { fixed: true } })], {}, ended, open)).toEqual(again)
    expect(holdRechecks([check({ state: 'failed', result: null })], {}, ended, open)).toEqual(again)
  })

  it('runs once: not again when a newer check is waiting, running or finished', () => {
    for (const state of ['queued', 'running', 'done', 'failed'] as const) expect(holdRechecks([check(), check({ id: 'v2', state, createdAt: at(31) })], {}, ended, open)).toEqual([])
  })

  it('waits for a check that still runs with the hold', () => {
    expect(holdRechecks([check({ state: 'running' })], {}, ended, open)).toEqual([])
  })

  it('does nothing without an earlier check, for a closed bug, or while another bug of the same fix is on hold', () => {
    expect(holdRechecks([], {}, ended, open)).toEqual([])
    expect(holdRechecks([check()], {}, ended, new Set())).toEqual([])
    expect(holdRechecks([check({ input: { bugs: 'SHOP-2, SHOP-3', pr: '7' } })], { 'SHOP-3': 'later' }, ended, open)).toEqual([])
  })

  it('checks a fix of two bugs once when both holds ended', () => {
    expect(holdRechecks([check({ input: { bugs: 'SHOP-2, SHOP-3', pr: '7' } })], {}, { 'SHOP-2': at(30), 'SHOP-3': at(31) }, open)).toHaveLength(1)
  })
})

describe('a check that is started later', () => {
  it('carries the hold of now, not the one it was copied with', () => {
    expect(withCurrentHold({ kind: 'verify', subject: '#7', input: { bugs: 'SHOP-2', hold: 'old' } }, {}).input).toEqual({ bugs: 'SHOP-2' })
    expect(withCurrentHold({ kind: 'verify', subject: '#7', input: { bugs: 'SHOP-2' } }, { 'SHOP-2': 'new' }).input).toEqual({ bugs: 'SHOP-2', hold: 'new' })
  })
})
