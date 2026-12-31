import { describe, expect, it } from 'vitest'
import { createCpuShares, type ShareInput, type SharesByMachine } from '../../server/cpuGroups.ts'
import type { Machine } from '../../server/machines.ts'
import type { ClaudeProcess, KnownSession } from '../factory/activity/machineSessions'
import { placesOf } from '../factory/projectOf'
import { type Claims, claimsOf, cpuByProject, cpuParts, cpuText, type CpuUse, type MachineCpu, type MachineShares, needsLook, projectFinder } from './cpuShare'
import type { Priorities } from './priority'

const places = placesOf([{ ticket: 'ANCR-1', title: 'Team members', tickets: [{ id: 'ANCR-1', title: 'Team members' }, { id: 'ANCR-11', title: 'A part' }], prs: [] }])
const known = (over: Partial<KnownSession>): KnownSession => ({ what: '', title: '', ticket: null, href: '', ids: [], folders: [], machine: null, ...over })
const projectOf = projectFinder(places, [{ id: 'w-1', project: 'ANCR-1' }, { id: 'w-2' }], {})

describe('what tells the processes of a project', () => {
  it('names the project of a sub-ticket, and of work without a ticket that you put under one', () => {
    const list = [known({ ticket: 'ANCR-11', ids: ['a'] }), known({ href: '?work=w-1', ids: ['b'], folders: ['~/x'], machine: 'homebox' }), known({ href: '?work=w-2', ids: ['c'] })]
    expect(claimsOf(list, 'homebox', projectOf, ['ANCR-1', 'ANCR-11'])).toEqual({ ids: { a: 'ANCR-1', b: 'ANCR-1' }, folders: [{ folder: '~/x', project: 'ANCR-1' }], tickets: { 'ANCR-11': 'ANCR-1' } })
    expect(claimsOf(list, 'dev-vm', projectOf, []).folders).toEqual([])
  })

  it('believes the first record that names a session, also when that one has no project', () => {
    expect(claimsOf([known({ ids: ['a'] }), known({ ids: ['a'], ticket: 'ANCR-1' })], 'homebox', projectOf, []).ids).toEqual({})
  })
})

describe('a sub-ticket with a priority of its own', () => {
  const own = projectFinder(places, [], { 'ANCR-1': 'high', 'ANCR-11': 'low' })
  it('has its own group and its own part of the bar', () => {
    expect(claimsOf([known({ ticket: 'ANCR-11', ids: ['a'] }), known({ ticket: 'ANCR-1', ids: ['b'] })], 'homebox', own, ['ANCR-1', 'ANCR-11'])).toEqual({ ids: { a: 'ANCR-11', b: 'ANCR-1' }, folders: [], tickets: {} })
  })
  it('counts for its project again when it has none any more, also what its old group used', () => {
    const cpuUse: CpuUse = { mac: false, claude: [], others: [], groups: [{ ticket: 'ANCR-1', use: 0.2 }, { ticket: 'ANCR-11', use: 0.3 }] }
    expect(cpuByProject({ cpuUsed: 0.5, cpuUse }, [], 'homebox', [], projectOf)?.projects).toEqual([{ ticket: 'ANCR-1', use: 0.5 }])
  })
})

describe('when a machine needs a look', () => {
  it('is only while a project is high or low, or something there must be undone', () => {
    expect(needsLook({}, undefined)).toBe(false)
    expect(needsLook({}, { can: true, holds: false })).toBe(false)
    expect(needsLook({}, { can: true, holds: true })).toBe(true)
    expect(needsLook({ 'ANCR-1': 'high' }, undefined)).toBe(true)
  })
  it('is not for a high project on a Mac', () => {
    expect(needsLook({ 'ANCR-1': 'high' }, { can: true, holds: false, mac: true })).toBe(false)
    expect(needsLook({ 'ANCR-1': 'low' }, { can: true, holds: false, mac: true })).toBe(true)
  })
})

describe('sharing the CPU on the machines', () => {
  const box: Machine = { id: 'homebox', name: 'homebox', host: 'homebox' }
  const NONE: Claims = { ids: {}, folders: [], tickets: {} }
  const world = (priorities: Priorities, over: { answer?: (input: ShareInput) => Promise<MachineShares>; answers?: boolean; claims?: Claims | null; shares?: SharesByMachine } = {}) => {
    const state = { priorities, shares: over.shares ?? {}, asked: [] as ShareInput[], now: 0 }
    const share = createCpuShares({
      machines: async () => [box],
      priorities: async () => state.priorities,
      claims: async () => (over.claims === undefined ? NONE : over.claims),
      answers: () => over.answers ?? true,
      ask: (_machine, input) => {
        state.asked.push(input)
        return over.answer?.(input) ?? Promise.resolve({ can: true, holds: Object.keys(input.levels).length > 0 })
      },
      read: async () => state.shares,
      write: async (shares) => void (state.shares = shares),
      now: () => state.now,
    })
    return { state, share }
  }

  it('asks no machine while every project is normal', async () => {
    const { state, share } = world({})
    await share()
    expect(state.asked).toEqual([])
  })

  it('goes on until the last group is back at its usual share, then stops asking', async () => {
    const { state, share } = world({ 'ANCR-1': 'high' })
    await share()
    expect(state.shares.homebox.holds).toBe(true)
    state.priorities = {}
    await share()
    await share()
    expect(state.asked.map((input) => input.levels)).toEqual([{ 'ANCR-1': 'high' }, {}])
    expect(state.shares.homebox.holds).toBe(false)
  })

  it('remembers that there may be something to undo when the answer got lost', async () => {
    const { state, share } = world({ 'ANCR-1': 'low' }, { answer: () => Promise.reject(new Error('ssh was cut off')) })
    await share()
    expect(state.shares.homebox).toEqual({ can: true, holds: true })
  })

  it('leaves out a machine that does not answer, and waits until the projects are known', async () => {
    for (const over of [{ answers: false }, { claims: null }]) {
      const { state, share } = world({ 'ANCR-1': 'low' }, over)
      await share()
      expect(state.asked).toEqual([])
    }
  })

  it('asks a machine that cannot do it only twice an hour', async () => {
    const { state, share } = world({ 'ANCR-1': 'low' }, { answer: async () => ({ can: false, holds: false, why: 'it has no systemd session of its user' }) })
    await share()
    await share()
    expect(state.asked).toHaveLength(1)
    expect(state.shares.homebox).toEqual({ can: false, holds: false, why: 'it has no systemd session of its user' })
    state.now = 31 * 60_000
    await share()
    expect(state.asked).toHaveLength(2)
  })

  it('looks once more when the level changes during a look', async () => {
    const { state, share } = world({ 'ANCR-1': 'low' })
    const first = share()
    await Promise.resolve()
    await Promise.resolve()
    state.priorities = { 'ANCR-1': 'high' }
    await Promise.all([first, share(), share()])
    expect(state.asked.at(-1)?.levels).toEqual({ 'ANCR-1': 'high' })
    expect(state.asked.length).toBeLessThanOrEqual(2)
  })
})

describe('who uses the CPU of a machine now', () => {
  const process = (pid: number, cwd: string): ClaudeProcess => ({ pid, sessionId: null, cwd, branch: null, state: 'running', upSeconds: null, lastAt: null, cpu: null })
  const use = (over: Partial<CpuUse>): CpuUse => ({ mac: false, claude: [], others: [], groups: [], ...over })
  const cpu = (cpuUse: CpuUse | undefined, cpuUsed: number | undefined = 0.8) =>
    cpuByProject({ cpuUsed, cpuUse, claude: [process(1, '/home/m/pr-review-work/sessions/ancr-11-s1'), process(2, '/home/m/pr-review-work/sessions/ancr-2-s1'), process(3, '/home/m/notes')] }, [], 'homebox', [], projectOf)

  it('adds up the sessions of a project and what runs in their folders; the rest is other programs', () => {
    const found = cpu(use({ claude: [{ pid: 1, use: 0.3 }, { pid: 2, use: 0.1 }, { pid: 3, use: 0.2 }], others: [{ cwd: '/home/m/pr-review-work/sessions/ancr-1-s2/packages', use: 0.1 }] }))
    expect(found?.projects.map(({ ticket, use: share }) => [ticket, Math.round(share * 100)])).toEqual([['ANCR-1', 40], ['ANCR-2', 10]])
    expect([Math.round((found?.other ?? 0) * 100), Math.round((found?.free ?? 0) * 100)]).toEqual([30, 20])
  })

  it('takes the count of a group when it saw more: processes that are gone already', () => {
    expect(cpu(use({ claude: [{ pid: 1, use: 0.1 }], groups: [{ ticket: 'ANCR-1', use: 0.5 }] }))?.projects[0]).toEqual({ ticket: 'ANCR-1', use: 0.5 })
  })

  it('never adds up to more than the machine', () => {
    const found = cpu(use({ claude: [{ pid: 1, use: 0.9 }, { pid: 2, use: 0.6 }] }), 0.7)
    expect(found?.projects.reduce((sum, project) => sum + project.use, 0)).toBeCloseTo(1)
    expect(found).toMatchObject({ other: 0, free: 0 })
  })

  it('says nothing when the machine did not measure it', () => {
    expect(cpu(undefined)).toBeNull()
    expect(cpuByProject({ cpuUse: use({}) }, [], 'homebox', [], projectOf)).toBeNull()
  })

  const shown: MachineCpu = { mac: false, projects: [{ ticket: 'ANCR-1', use: 0.45 }, { ticket: 'ANCR-2', use: 0.2 }, { ticket: 'ANCR-3', use: 0.001 }], other: 0.05, free: 0.299 }
  it('says it in words, with the level of a project that is not normal', () => {
    expect(cpuText(shown, { 'ANCR-1': 'high' }, places.nameOf)).toBe('CPU now: Team members (high) 45%, ANCR-2 20%, other 5%, free 30%.')
    expect(cpuParts(shown, { 'ANCR-1': 'high' }).map((part) => part.level)).toEqual(['high', 'normal', 'other'])
  })
  it('adds what a Mac or a machine without groups cannot do', () => {
    expect(cpuText({ ...shown, mac: true }, {}, places.nameOf)).toMatch(/On a Mac the app can slow down low projects, but it cannot put a high one first\.$/)
    expect(cpuText(shown, { 'ANCR-1': 'high' }, places.nameOf, { can: false, holds: false })).toMatch(/This machine cannot give one project more CPU/)
    expect(cpuText(shown, {}, places.nameOf, { can: false, holds: false })).not.toMatch(/cannot/)
    expect(cpuText({ mac: true, projects: [], other: 0, free: 1 }, {}, places.nameOf)).toBe('CPU now: free 100%. No Claude session of your projects.')
  })
})
