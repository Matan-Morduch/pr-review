import { describe, expect, it } from 'vitest'
import { cpuBusy, DEFAULT_CEILING, loadSummary, type MachineLoad, recommendMachine, roomFor } from './machinePick'

const GB = 1024 ** 3

const machine = (id: string, change: Partial<MachineLoad> = {}): MachineLoad => ({
  id,
  reachable: true,
  problems: [],
  cpus: 8,
  load1: 0.8,
  freeMemBytes: 16 * GB,
  totalMemBytes: 32 * GB,
  freeDiskBytes: 200 * GB,
  sessions: 0,
  checkedAt: '2026-12-02T10:00:00.000Z',
  ...change,
})

describe('recommendMachine', () => {
  it('picks the machine with the most free memory when CPU load is the same', () => {
    expect(recommendMachine([machine('small'), machine('big', { freeMemBytes: 50 * GB })])).toBe('big')
  })

  it('prefers an idle machine over a busy one with a little more memory', () => {
    expect(recommendMachine([machine('busy', { freeMemBytes: 20 * GB, load1: 7.2 }), machine('idle', { freeMemBytes: 16 * GB, load1: 0.1 })])).toBe('idle')
  })

  it('never picks a machine that is not ready', () => {
    expect(recommendMachine([machine('broken', { freeMemBytes: 60 * GB, problems: ['gh is not logged in to GitHub.'] }), machine('fine')])).toBe('fine')
  })

  it('never picks a machine that does not answer', () => {
    expect(recommendMachine([machine('off', { freeMemBytes: 60 * GB, reachable: false }), machine('fine')])).toBe('fine')
  })

  it('skips a machine with almost no disk left', () => {
    expect(recommendMachine([machine('full', { freeMemBytes: 60 * GB, freeDiskBytes: 5 * GB }), machine('fine')])).toBe('fine')
  })

  it('skips a machine with almost no memory left', () => {
    expect(recommendMachine([machine('tight', { freeMemBytes: 2 * GB, load1: 0 }), machine('fine')])).toBe('fine')
  })

  it('recommends nothing when no machine fits', () => {
    expect(recommendMachine([machine('off', { reachable: false })])).toBeNull()
  })
})

describe('loadSummary', () => {
  it('says how free a machine is', () => {
    expect(loadSummary(machine('one', { sessions: 2 }))).toBe('16 GB memory free · 200 GB disk free · CPU 10% · 2 Claude running')
  })

  it('gives the reason for a machine that does not answer', () => {
    expect(loadSummary(machine('off', { reachable: false, problems: ['homebox did not answer within 45s'] }))).toBe('homebox did not answer within 45s')
  })
})

describe('how busy the CPU is', () => {
  it('uses the measured CPU use when the machine reports it, not the load average', () => {
    expect(cpuBusy(machine('mac', { cpus: 16, load1: 17, cpuUsed: 0.21 }))).toBe(0.21)
  })

  it('falls back to the load average per core, at most 100%, for a machine that does not report it yet', () => {
    expect(cpuBusy(machine('old', { cpus: 8, load1: 2 }))).toBe(0.25)
    expect(cpuBusy(machine('old', { cpus: 8, load1: 20 }))).toBe(1)
  })
})

describe('placing by load, order and CPU limit', () => {
  it('picks the least busy machine, by CPU or memory, whichever is fuller', () => {
    expect(recommendMachine([machine('dev-vm', { cpuUsed: 1, freeMemBytes: 60 * GB, totalMemBytes: 64 * GB }), machine('homebox', { cpuUsed: 0.13 }), machine('anchor-mac', { cpuUsed: 0.53 })])).toBe('homebox')
  })

  it('never places new work on a machine at or near 100% CPU', () => {
    expect(recommendMachine([machine('dev-vm', { cpuUsed: 0.95, freeMemBytes: 60 * GB, totalMemBytes: 64 * GB })])).toBeNull()
    expect(DEFAULT_CEILING).toBeLessThan(1)
  })

  it('never places new work on a machine at or above its own CPU limit', () => {
    expect(recommendMachine([machine('mac', { cpuUsed: 0.8, ceiling: 0.8 })])).toBeNull()
    expect(recommendMachine([machine('mac', { cpuUsed: 0.79, ceiling: 0.8 })])).toBe('mac')
  })

  it('uses a machine marked "use last" only when every other machine is full or down', () => {
    const mac = machine('mac', { cpuUsed: 0, last: true })
    expect(recommendMachine([mac, machine('homebox', { cpuUsed: 0.7 })])).toBe('homebox')
    expect(recommendMachine([mac, machine('homebox', { cpuUsed: 0.99 }), machine('dev-vm', { reachable: false })])).toBe('mac')
  })

  it('counts how many more sessions fit, never on a full machine', () => {
    expect(roomFor(machine('full', { cpuUsed: 0.9 }))).toBe(0)
    expect(roomFor(machine('mac', { cpus: 12, cpuUsed: 0.2, ceiling: 0.8, freeMemBytes: 40 * GB }))).toBe(3)
    expect(roomFor(machine('tight', { cpus: 16, cpuUsed: 0, freeMemBytes: 9 * GB }))).toBe(2)
    expect(roomFor(machine('edge', { cpus: 12, cpuUsed: 0.85 }))).toBe(1)
  })
})
