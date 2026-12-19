import { describe, expect, it } from 'vitest'
import { machineFrom, settingsFrom, settingsText, withSettings } from './machineSettings'
import type { MachineLoad } from './machinePick'

const load: MachineLoad = { id: 'mac', reachable: true, problems: [], cpus: 12, load1: 1, freeMemBytes: 1, totalMemBytes: 2, freeDiskBytes: null, sessions: 0, checkedAt: 'x' }

describe('stored machines', () => {
  it('loads an old machine with the usual settings: no limit, normal order', () => {
    expect(machineFrom({ id: 'homebox', name: 'homebox', host: 'matan@homebox' })).toEqual({ id: 'homebox', name: 'homebox', host: 'matan@homebox' })
    expect(machineFrom({ id: 'anchor-mac', name: 'anchor-mac', host: 'anchor-mac', account: 'team', junk: 1 })).toEqual({ id: 'anchor-mac', name: 'anchor-mac', host: 'anchor-mac', account: 'team' })
  })

  it('keeps "use last" and a CPU limit, and drops values that make no sense', () => {
    expect(machineFrom({ id: 'mac', name: 'MacBook', host: 'me@mac', useLast: true, cpuLimit: 80 })).toEqual({ id: 'mac', name: 'MacBook', host: 'me@mac', useLast: true, cpuLimit: 80 })
    expect(machineFrom({ id: 'mac', name: 'MacBook', host: 'me@mac', useLast: 'yes', cpuLimit: 300 })).toEqual({ id: 'mac', name: 'MacBook', host: 'me@mac' })
  })

  it('keeps the VPN check with its address, and drops an address that makes no sense', () => {
    expect(machineFrom({ id: 'mac', name: 'anchor-mac', host: 'anchor-mac', vpnCheck: '10.105.0.50:5432' })).toEqual({ id: 'mac', name: 'anchor-mac', host: 'anchor-mac', vpnCheck: '10.105.0.50:5432' })
    expect(machineFrom({ id: 'mac', name: 'anchor-mac', host: 'anchor-mac', vpnCheck: 'nowhere' })).toEqual({ id: 'mac', name: 'anchor-mac', host: 'anchor-mac' })
  })

  it('refuses a machine without name or host', () => {
    expect(machineFrom({ id: 'x', name: 'x' })).toBeNull()
    expect(machineFrom(null)).toBeNull()
  })
})

describe('settings from the form', () => {
  it('reads order and CPU limit, a blank limit meaning none', () => {
    expect(settingsFrom({ useLast: true, cpuLimit: 80 })).toEqual({ useLast: true, cpuLimit: 80 })
    expect(settingsFrom({ useLast: false, cpuLimit: null })).toEqual({})
    expect(settingsFrom({ cpuLimit: '75' })).toEqual({ cpuLimit: 75 })
  })

  it('refuses a limit outside 10 to 100%', () => {
    expect(() => settingsFrom({ cpuLimit: 5 })).toThrow('10 and 100')
    expect(() => settingsFrom({ cpuLimit: 'lots' })).toThrow('10 and 100')
  })

  it('reads the VPN check: off when empty, refused when the address is not host:port', () => {
    expect(settingsFrom({ useLast: false, cpuLimit: null, vpnCheck: ' 10.105.0.50:5432 ' })).toEqual({ vpnCheck: '10.105.0.50:5432' })
    expect(settingsFrom({ vpnCheck: null })).toEqual({})
    expect(settingsFrom({ vpnCheck: '' })).toEqual({})
    expect(() => settingsFrom({ vpnCheck: '10.105.0.50' })).toThrow('host:port')
  })

  it('says the settings in plain words', () => {
    expect(settingsText({ useLast: true, cpuLimit: 80 })).toBe('used last · CPU limit 80%')
    expect(settingsText({ vpnCheck: '10.105.0.50:5432' })).toBe('checks the VPN at 10.105.0.50:5432')
    expect(settingsText({})).toBe('')
  })
})

describe('loads carry the settings', () => {
  it('puts the limit as a share and the order on the load', () => {
    expect(withSettings({ useLast: true, cpuLimit: 80 }, load)).toEqual({ ...load, ceiling: 0.8, last: true })
    expect(withSettings({}, load)).toEqual(load)
  })
})
