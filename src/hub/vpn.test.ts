import { describe, expect, it } from 'vitest'
import type { MachineLoad } from './machinePick'
import { databasePlace, isVpnDown, needsDatabase, nextVpnState, vpnAddressOf, vpnDownFacts, vpnReason, vpnStatesFrom, vpnTag } from './vpn'

const AT = '2026-12-19T09:00:00.000Z'
const LATER = '2026-12-19T09:01:00.000Z'
const load = (id: string, over: Partial<MachineLoad> = {}): MachineLoad => ({ id, reachable: true, problems: [], cpus: 8, load1: 1, freeMemBytes: 32 * 1024 ** 3, totalMemBytes: 64 * 1024 ** 3, freeDiskBytes: null, sessions: 0, checkedAt: AT, ...over })

describe('the address to test', () => {
  it('takes host:port with a port from 1 to 65535', () => {
    expect(vpnAddressOf('10.105.0.50:5432')).toEqual({ host: '10.105.0.50', port: 5432 })
    expect(vpnAddressOf(' db.internal:6543 ')).toEqual({ host: 'db.internal', port: 6543 })
  })

  it('refuses anything else', () => {
    for (const bad of ['10.105.0.50', ':5432', '10.105.0.50:0', '10.105.0.50:70000', '-oProxy:22', 'a b:1', 'host:12x', 42, null]) expect(vpnAddressOf(bad)).toBeNull()
  })
})

describe('the state of a check', () => {
  it('keeps the time it changed while the answer stays the same', () => {
    const down = nextVpnState(undefined, '10.105.0.50:5432', { up: false, detail: 'ETIMEDOUT' }, AT)
    expect(down).toEqual({ address: '10.105.0.50:5432', up: false, since: AT, checkedAt: AT, detail: 'ETIMEDOUT' })
    expect(nextVpnState(down, '10.105.0.50:5432', { up: false, detail: 'ETIMEDOUT' }, LATER)).toEqual({ ...down, checkedAt: LATER })
    expect(nextVpnState(down, '10.105.0.50:5432', { up: true, detail: '' }, LATER)).toEqual({ address: '10.105.0.50:5432', up: true, since: LATER, checkedAt: LATER, detail: '' })
  })

  it('starts again when the address changed', () => {
    const down = nextVpnState(undefined, '10.105.0.50:5432', { up: false, detail: '' }, AT)
    expect(nextVpnState(down, '10.0.0.1:5432', { up: false, detail: '' }, LATER).since).toBe(LATER)
  })

  it('is down only for the address the machine checks now', () => {
    const states = { mac: nextVpnState(undefined, '10.105.0.50:5432', { up: false, detail: '' }, AT) }
    expect(isVpnDown({ id: 'mac', vpnCheck: '10.105.0.50:5432' }, states)).toBe(true)
    expect(isVpnDown({ id: 'mac', vpnCheck: '10.0.0.1:5432' }, states)).toBe(false)
    expect(isVpnDown({ id: 'mac' }, states)).toBe(false)
    expect(isVpnDown({ id: 'other', vpnCheck: '10.105.0.50:5432' }, states)).toBe(false)
  })

  it('reads the saved states and drops what makes no sense', () => {
    expect(vpnStatesFrom({ mac: { address: '10.105.0.50:5432', up: false, since: AT, checkedAt: AT, detail: 'x' }, bad: { up: 'no' } })).toEqual({ mac: { address: '10.105.0.50:5432', up: false, since: AT, checkedAt: AT, detail: 'x' } })
    expect(vpnStatesFrom(null)).toEqual({})
  })
})

describe('the tag in the list of machines', () => {
  it('says VPN ok in green, and down with the time it went down and what to do', () => {
    expect(vpnTag({ address: 'a:1', up: true, since: AT, checkedAt: AT, detail: '' }, 'anchor-mac')).toEqual({ tone: 'done', text: 'VPN ok', hint: null })
    const down = vpnTag({ address: 'a:1', up: false, since: AT, checkedAt: AT, detail: '' }, 'anchor-mac')
    expect(down?.tone).toBe('stopped')
    expect(down?.text).toMatch(/^VPN down · since \d\d:\d\d$/)
    expect(down?.hint).toBe('Connect the VPN (OpenVPN Connect) on anchor-mac')
  })

  it('shows nothing when the machine does not check its VPN or has no answer yet', () => {
    expect(vpnTag(null, 'dev-vm')).toBeNull()
  })
})

describe('work that needs the database', () => {
  it('is the investigations, dev tests, checks on demo and checks in production', () => {
    expect(['investigate', 'devtest', 'verify', 'monitor', 'alert'].filter(needsDatabase)).toEqual(['investigate', 'devtest', 'verify', 'monitor', 'alert'])
    expect(['fix', 'build', 'implement', 'chat', 'ticket', 'ask', 'replies', 'spec-sync', 'improvements', 'done-report', 'handover', 'research', 'revert', 'idea', 'task', 'design', 'check'].filter(needsDatabase)).toEqual([])
  })
})

describe('where work that needs the database goes', () => {
  it('stays where it was meant to go while the VPN there is fine', () => {
    expect(databasePlace('mac', [load('mac'), load('vm')], new Set())).toEqual({ id: 'mac', instead: false })
  })

  it('goes to the least busy other machine that can take it while the VPN there is down', () => {
    expect(databasePlace('mac', [load('mac'), load('busy', { cpuUsed: 0.8 }), load('vm', { cpuUsed: 0.1 })], new Set(['mac']))).toEqual({ id: 'vm', instead: true })
  })

  it('skips other machines whose VPN is down too, and those that do not answer', () => {
    expect(databasePlace('mac', [load('mac'), load('other'), load('gone', { reachable: false })], new Set(['mac', 'other']))).toEqual({ id: 'mac', instead: false })
  })
})

describe('what a failed run says', () => {
  it('names the VPN instead of a raw connection error', () => {
    expect(vpnReason('anchor-mac', 'connect ETIMEDOUT 10.105.0.50:5432\nmore')).toBe('VPN down on anchor-mac: connect ETIMEDOUT 10.105.0.50:5432')
    expect(vpnReason('anchor-mac', '')).toBe('VPN down on anchor-mac')
    expect(vpnReason('anchor-mac', 'VPN down on anchor-mac: x')).toBe('VPN down on anchor-mac: x')
  })
})

describe('the Inbox card', () => {
  it('is one per machine whose VPN is down, while it is down', () => {
    const machines = [
      { id: 'mac', name: 'anchor-mac', vpnCheck: 'a:1' },
      { id: 'box', name: 'homebox', vpnCheck: 'a:1' },
      { id: 'vm', name: 'dev-vm' },
    ]
    const states = { mac: nextVpnState(undefined, 'a:1', { up: false, detail: '' }, AT), box: nextVpnState(undefined, 'a:1', { up: true, detail: '' }, AT), vm: nextVpnState(undefined, 'a:1', { up: false, detail: '' }, AT) }
    expect(vpnDownFacts(machines, states)).toEqual([{ id: 'mac', name: 'anchor-mac', since: AT }])
  })
})
