import { describe, expect, it } from 'vitest'
import { groupByMachine, machineOfHost, usageText } from './agentMachines'

const machines = [
  { id: 'dev-vm', name: 'dev-vm', host: 'dev-vm' },
  { id: 'homebox', name: 'homebox', host: 'matan@homebox' },
  { id: 'anchor-mac', name: 'anchor-mac', host: 'anchor-mac' },
]
const GB = 1024 ** 3

describe('which machine a Claude run is on', () => {
  it('matches the ssh host, with or without the user', () => {
    expect(machineOfHost('dev-vm', machines, 'homebox')).toBe('dev-vm')
    expect(machineOfHost('homebox', machines, 'x')).toBe('homebox')
    expect(machineOfHost('matan@homebox', machines, 'x')).toBe('homebox')
  })

  it('a run on the app server itself is on the machine named like this server', () => {
    expect(machineOfHost(null, machines, 'homebox')).toBe('homebox')
  })

  it('an unknown host is on no known machine', () => {
    expect(machineOfHost('elsewhere', machines, 'homebox')).toBeNull()
    expect(machineOfHost(null, machines, 'laptop')).toBeNull()
  })
})

describe('working agents split by machine', () => {
  it('lists every machine in order, idle ones too, and agents on no known machine last', () => {
    const agents = [
      { id: 'a', machine: 'homebox' },
      { id: 'b', machine: null },
      { id: 'c', machine: 'dev-vm' },
      { id: 'd', machine: 'homebox' },
    ]
    expect(groupByMachine(agents, machines).map((group) => [group.id, group.agents.map((agent) => agent.id)])).toEqual([
      ['dev-vm', ['c']],
      ['homebox', ['a', 'd']],
      ['anchor-mac', []],
      [null, ['b']],
    ])
  })

  it('leaves out the unknown group when every agent has a machine', () => {
    expect(groupByMachine([{ id: 'a', machine: 'dev-vm' }], machines).map((group) => group.id)).toEqual(['dev-vm', 'homebox', 'anchor-mac'])
  })
})

describe('machine usage in one line', () => {
  const load = { id: 'homebox', reachable: true, problems: [], cpus: 8, load1: 2, freeMemBytes: 12 * GB, totalMemBytes: 32 * GB, freeDiskBytes: 200 * GB, sessions: 3, checkedAt: '' }

  it('says CPU, memory and disk', () => {
    expect(usageText(load)).toBe('CPU 25% of 8 cores · memory 20 of 32 GB used · 200 GB disk free')
  })

  it('leaves out the disk when it is not known', () => {
    expect(usageText({ ...load, freeDiskBytes: null })).toBe('CPU 25% of 8 cores · memory 20 of 32 GB used')
  })

  it('says why a machine does not answer', () => {
    expect(usageText({ ...load, reachable: false, problems: ['Connection timed out'] })).toBe('Not answering: Connection timed out')
  })

  it('says nothing before the load is known', () => {
    expect(usageText(undefined)).toBe('')
  })
})
