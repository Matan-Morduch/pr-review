import { describe, expect, it } from 'vitest'
import { machineOfHost } from './agentMachines'

const machines = [
  { id: 'dev-vm', name: 'dev-vm', host: 'dev-vm' },
  { id: 'homebox', name: 'homebox', host: 'matan@homebox' },
  { id: 'anchor-mac', name: 'anchor-mac', host: 'anchor-mac' },
]

describe('which machine a Claude run is on', () => {
  it('matches the ssh host, with or without the user', () => {
    expect(machineOfHost('dev-vm', machines, 'homebox')).toBe('dev-vm')
    expect(machineOfHost('homebox', machines, 'x')).toBe('homebox')
    expect(machineOfHost('matan@homebox', machines, 'x')).toBe('homebox')
  })

  it('a run on the app server itself is on the machine named like this server', () => {
    expect(machineOfHost(null, machines, 'homebox')).toBe('homebox')
  })

  it('a run on the app server is on the machine the app reaches without ssh', () => {
    expect(machineOfHost(null, [...machines, { id: 'here', name: 'This Mac', host: 'local' }], 'laptop')).toBe('here')
    expect(machineOfHost('local', [{ id: 'here', name: 'This Mac', host: 'local' }], 'laptop')).toBe('here')
  })

  it('an unknown host is on no known machine', () => {
    expect(machineOfHost('elsewhere', machines, 'homebox')).toBeNull()
    expect(machineOfHost(null, machines, 'laptop')).toBeNull()
  })
})
