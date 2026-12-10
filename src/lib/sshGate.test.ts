import { describe, expect, it } from 'vitest'
import { BREAKER_MAX_MS, CONNECTING_PER_HOST, createGate, reconnectDelayMs } from './sshGate'

describe('the ssh gate of a machine', () => {
  it('lets only a few connections log in at once and starts the next one when a slot frees', () => {
    const gate = createGate()
    const started: number[] = []
    const releases = Array.from({ length: CONNECTING_PER_HOST + 2 }, (_, index) => gate.request('homebox', 0, () => started.push(index)))
    expect(started).toEqual([0, 1, 2, 3])
    releases[0]?.connected(0)
    expect(started).toEqual([0, 1, 2, 3, 4])
    releases[2]?.failed(0)
    expect(started).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('keeps each machine separate', () => {
    const gate = createGate()
    const started: string[] = []
    for (let index = 0; index < CONNECTING_PER_HOST; index += 1) gate.request('homebox', 0, () => started.push(`h${index}`))
    gate.request('dev-vm', 0, () => started.push('d0'))
    expect(started).toContain('d0')
  })

  it('stops trying a machine after three failed logins in a row, then lets one probe through', () => {
    const gate = createGate()
    for (let index = 0; index < 3; index += 1) gate.request('dev-vm', 0, () => undefined)?.failed(1000)
    expect(gate.state('dev-vm', 1000)).toMatchObject({ open: true, retryAt: 31_000 })
    expect(gate.request('dev-vm', 2000, () => undefined)).toBeNull()
    const probe = gate.request('dev-vm', 31_000, () => undefined)
    expect(probe).not.toBeNull()
    expect(gate.request('dev-vm', 31_001, () => undefined)).toBeNull()
    probe?.failed(31_500)
    expect(gate.state('dev-vm', 31_500)).toMatchObject({ open: true, retryAt: 91_500 })
  })

  it('closes the breaker again on the first good login', () => {
    const gate = createGate()
    for (let index = 0; index < 3; index += 1) gate.request('dev-vm', 0, () => undefined)?.failed(0)
    gate.request('dev-vm', 30_000, () => undefined)?.connected(30_100)
    expect(gate.state('dev-vm', 30_100)).toMatchObject({ open: false, failures: 0 })
    expect(gate.request('dev-vm', 30_200, () => undefined)).not.toBeNull()
  })

  it('never waits longer than ten minutes between probes', () => {
    const gate = createGate()
    let now = 0
    for (let index = 0; index < 20; index += 1) {
      const attempt = gate.request('dev-vm', now, () => undefined)
      attempt?.failed(now)
      now = gate.state('dev-vm', now).retryAt ?? now
    }
    const state = gate.state('dev-vm', now)
    expect((state.retryAt ?? 0) - now).toBeLessThanOrEqual(BREAKER_MAX_MS)
  })

  it('does not count a cancelled login as a failure', () => {
    const gate = createGate()
    for (let index = 0; index < 5; index += 1) gate.request('dev-vm', 0, () => undefined)?.cancel()
    expect(gate.state('dev-vm', 0)).toMatchObject({ open: false, failures: 0 })
  })

  it('counts what is open, for the watchdog', () => {
    const gate = createGate()
    const first = gate.request('homebox', 0, () => undefined)
    gate.request('homebox', 0, () => undefined)
    first?.connected(0)
    expect(gate.counts()).toEqual({ homebox: { connecting: 1, waiting: 0 } })
  })
})

describe('reconnecting a followed run', () => {
  it('backs off from 10 seconds to at most 5 minutes', () => {
    expect([0, 1, 2, 3, 10].map(reconnectDelayMs)).toEqual([10_000, 20_000, 40_000, 80_000, 300_000])
  })
})
