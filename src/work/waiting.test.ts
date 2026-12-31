import { describe, expect, it } from 'vitest'
import type { MachineLoad } from '../hub/machinePick'
import { decideWaiting, type InLine, MAX_LOW_WAIT_MS, movedWaiting, type Waiter, waitText } from './waiting'

const GB = 1024 ** 3
const NOW = Date.parse('2026-12-31T12:00:00Z')
const MIN = 60_000
// One place: 30% free of 8 cores is one session of two cores.
const load = (id: string, over: Partial<MachineLoad> = {}): MachineLoad => ({ id, reachable: true, problems: [], cpus: 8, load1: 1, cpuUsed: 0.6, freeMemBytes: 30 * GB, totalMemBytes: 64 * GB, freeDiskBytes: 200 * GB, sessions: 1, herdr: true, checkedAt: '', ...over })
const full = { cpuUsed: 0.95 }
const quiet = { cpuUsed: 0.05 }
const names = ['homebox', 'dev-vm', 'mac'].map((id) => ({ id, name: id }))
const waiter = (name: string, over: Partial<Waiter> = {}): Waiter => ({ item: 'w-aaaaaaaa', name, project: `Project ${name}`, level: 'normal', wanted: 'homebox', lead: 'homebox', since: NOW - 10 * MIN, ...over })
const line = (waiters: Waiter[], loads: MachineLoad[], over: Partial<InLine> = {}) =>
  Object.fromEntries(decideWaiting({ waiters, loads, names, opening: [], now: NOW, paused: false, ...over }).map((decided) => [decided.waiter.name, 'start' in decided ? decided.start.machine : decided.wait]))
const low = (over: Partial<Waiter> = {}) => waiter('low', { level: 'low', ...over })
const until = new Date(NOW - 10 * MIN + MAX_LOW_WAIT_MS).toISOString()

describe('who gets the next free place', () => {
  it('goes to high first, then normal, then low, however long each waited', () => {
    const three = [low({ since: NOW - 60 * MIN }), waiter('normal', { since: NOW - 30 * MIN }), waiter('high', { level: 'high', since: NOW })]
    expect(line(three, [load('homebox')])).toEqual({ high: 'homebox', normal: { kind: 'nowhere', machine: 'homebox', first: 'Project high' }, low: { kind: 'ahead', machine: 'homebox', first: 'Project normal', until: new Date(NOW + 60 * MIN).toISOString() } })
  })

  it('goes to the oldest within one level', () => {
    const decided = decideWaiting({ waiters: [low({ name: 'young', since: NOW - MIN }), low({ name: 'old', since: NOW - 5 * MIN })], loads: [load('homebox')], names, opening: [], now: NOW, paused: false })
    expect(decided.map((one) => [one.waiter.name, 'start' in one])).toEqual([['old', true], ['young', false]])
  })

  it('serves two high projects alike: both start where there is room', () => {
    const two = [waiter('a', { level: 'high' }), waiter('b', { level: 'high', since: NOW })]
    expect(line(two, [load('homebox', quiet)])).toEqual({ a: 'homebox', b: 'homebox' })
    expect(line(two, [load('homebox', full)])).toEqual({ a: { kind: 'nowhere', machine: 'homebox' }, b: { kind: 'nowhere', machine: 'homebox' } })
  })

  it('counts the sessions that open right now', () => {
    const opening = [{ machine: 'homebox', level: 'high' as const, project: 'CRM' }]
    expect(line([low()], [load('homebox')], { opening })).toEqual({ low: { kind: 'ahead', machine: 'homebox', first: 'CRM', until } })
    expect(line([low()], [load('homebox', quiet)], { opening })).toEqual({ low: 'homebox' })
  })

  it('keeps a place for a part of a high project that has no session yet', () => {
    const part = waiter('part', { level: 'high', project: 'CRM', expected: true })
    expect(line([low(), part], [load('homebox')]).low).toMatchObject({ kind: 'ahead', first: 'CRM' })
    expect(line([low(), part], [load('homebox', quiet)]).low).toBe('homebox')
  })
})

describe('high and normal', () => {
  it('move to a freer machine and say why', () => {
    const [decided] = decideWaiting({ waiters: [waiter('a')], loads: [load('homebox', full), load('dev-vm')], names, opening: [], now: NOW, paused: false })
    expect(decided).toMatchObject({ start: { machine: 'dev-vm', moved: 'homebox is full: 95% busy, with a limit of 90%' } })
  })

  it('a normal session moves when a high one took the last place, and the reason is that project', () => {
    const [, decided] = decideWaiting({ waiters: [waiter('high', { level: 'high' }), waiter('a')], loads: [load('homebox'), load('dev-vm', { cpuUsed: 0.7 })], names, opening: [], now: NOW, paused: false })
    expect(decided).toMatchObject({ start: { machine: 'dev-vm', moved: 'the place on homebox goes to Project high first' } })
  })

  it('have no longest wait', () => {
    expect(line([waiter('a', { level: 'high', since: NOW - 10 * MAX_LOW_WAIT_MS })], [load('homebox', full)])).toEqual({ a: { kind: 'nowhere', machine: 'homebox' } })
  })
})

describe('a low session', () => {
  it('stays on its own machine while that is full, also when another one is free', () => {
    expect(line([low()], [load('homebox', full), load('dev-vm', quiet)])).toEqual({ low: { kind: 'full', machine: 'homebox', until } })
  })

  it('is not held by a high session that only another machine was asked for, once that one has its place', () => {
    const high = waiter('high', { level: 'high', wanted: 'dev-vm' })
    expect(line([low(), high], [load('homebox'), load('dev-vm')])).toEqual({ high: 'dev-vm', low: 'homebox' })
    // dev-vm is full, so the high one could run on homebox and takes the only place.
    expect(line([low(), high], [load('homebox'), load('dev-vm', full)])).toEqual({ high: 'homebox', low: { kind: 'ahead', machine: 'homebox', first: 'Project high', until } })
  })

  it('starts after exactly 2 hours, whatever the processor says and whoever waits', () => {
    const high = waiter('high', { level: 'high' })
    const loads = [load('homebox', full)]
    expect(line([low({ since: NOW - MAX_LOW_WAIT_MS + 1 }), high], loads).low).toMatchObject({ kind: 'full', first: 'Project high' })
    expect(line([low({ since: NOW - MAX_LOW_WAIT_MS }), high], loads).low).toBe('homebox')
  })

  it.each([
    ['memory', { freeMemBytes: GB }, { kind: 'memory', machine: 'homebox' }],
    ['disk', { freeDiskBytes: GB }, { kind: 'disk', machine: 'homebox' }],
    ['a machine that does not answer', { reachable: false, problems: ['ssh failed'] }, { kind: 'down', machine: 'homebox' }],
    ['a machine with a problem', { problems: ['no clone'] }, { kind: 'down', machine: 'homebox', problem: 'no clone' }],
  ])('%s holds it, after 2 hours too', (_what, over, wait) => {
    for (const since of [NOW, NOW - 2 * MAX_LOW_WAIT_MS]) expect(line([low({ since })], [load('homebox', over), load('dev-vm', quiet)])).toEqual({ low: wait })
  })

  it('that names a machine that runs no sessions waits on the one of its work', () => {
    expect(line([low({ wanted: 'nas', lead: 'dev-vm' })], [load('homebox', quiet), load('dev-vm', full)]).low).toMatchObject({ machine: 'dev-vm' })
    expect(line([low({ wanted: 'mac', lead: 'dev-vm' })], [load('mac', { ...quiet, herdr: false }), load('dev-vm', quiet)]).low).toBe('dev-vm')
  })

  it('goes on by the new rules once its project is raised', () => {
    const loads = [load('homebox', full), load('dev-vm')]
    expect(line([low()], loads).low).toMatchObject({ kind: 'full' })
    expect(line([low({ level: 'normal' })], loads).low).toBe('dev-vm')
    expect(line([low({ level: 'high' }), waiter('normal', { since: 0 })], [load('homebox')])).toMatchObject({ low: 'homebox', normal: { kind: 'nowhere' } })
  })
})

it('starts nothing while Autopilot is paused, except what you asked for just now', () => {
  expect(line([waiter('a'), waiter('b', { fresh: true })], [load('homebox', quiet)], { paused: true })).toEqual({ a: { kind: 'paused', machine: 'homebox' }, b: 'homebox' })
})

it('forgets what belongs to closed work, also as somebody who goes first', () => {
  expect(line([low(), waiter('high', { level: 'high', closed: true })], [load('homebox')])).toEqual({ low: 'homebox' })
})

describe('the words', () => {
  const say = (why: Parameters<typeof waitText>[0]) => waitText(why, (id) => id, NOW)
  it('names the machine, who goes first and the latest start', () => {
    expect(say({ kind: 'full', machine: 'homebox', first: 'CRM team members', until: new Date(NOW + 100 * MIN).toISOString() })).toBe('homebox is full, and CRM team members goes first. Starts by itself when there is room, in 1 h 40 min at the latest.')
    expect(say({ kind: 'ahead', machine: 'homebox', first: 'CRM', until: new Date(NOW + 120 * MIN).toISOString() })).toBe('CRM goes first on homebox. Starts by itself when there is room, in 2 h at the latest.')
    expect(say({ kind: 'nowhere', machine: 'homebox' })).toBe('No machine has room. Starts by itself when there is room.')
  })
  it('promises no time when memory or the machine itself is the reason', () => {
    expect(say({ kind: 'memory', machine: 'homebox' })).toBe('homebox has too little memory free. Starts by itself when there is enough again.')
    expect(say({ kind: 'down', machine: 'homebox' })).toBe('homebox does not answer. Starts by itself when homebox answers again.')
    expect(say({ kind: 'paused', machine: 'homebox' })).toBe('Autopilot is paused, so it does not start by itself.')
  })
})

it('moves what waited on a machine that is down, and what was lost there', () => {
  const session = (name: string, machine: string, over = {}) => ({ request: { machine, name, branch: name, base: 'master', prompt: 'x' }, since: '', why: null, ...over })
  const moved = movedWaiting([session('a', 'Homebox'), session('b', 'mac'), session('c', 'mac', { unsure: 'box' })], 'box', 'homebox', 'dev-vm')
  expect(moved.map((one) => [one.request.machine, one.unsure])).toEqual([['dev-vm', undefined], ['mac', undefined], ['dev-vm', undefined]])
})
