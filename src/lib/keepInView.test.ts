import { describe, expect, it } from 'vitest'
import { keepInView } from './keepInView'

const harness = () => {
  let time = 0
  let offset = 0
  const frames: (() => void)[] = []
  const listeners = new Map<string, () => void>()
  let scrolls = 0
  const stop = keepInView({
    offset: () => offset,
    recenter: () => {
      scrolls += 1
      offset = 0
    },
    now: () => time,
    frame: (run) => void frames.push(run),
    listen: (type, run) => void listeners.set(type, run),
    unlisten: (type) => void listeners.delete(type),
    forMs: 2000,
  })
  const tick = (ms: number) => {
    time += ms
    frames.splice(0).forEach((run) => run())
  }
  return { tick, shift: (px: number) => (offset = px), scrolls: () => scrolls, listeners, stop }
}

describe('keeping the drilled line in view while the step loads', () => {
  it('scrolls back when content above pushes the line away', () => {
    const run = harness()
    run.tick(16)
    run.shift(240)
    run.tick(16)
    expect(run.scrolls()).toBe(1)
  })

  it('leaves small moves alone', () => {
    const run = harness()
    run.shift(3)
    run.tick(16)
    expect(run.scrolls()).toBe(0)
  })

  it('stops after its time is up', () => {
    const run = harness()
    run.tick(2500)
    run.shift(240)
    run.tick(16)
    expect(run.scrolls()).toBe(0)
  })

  it('stops as soon as you scroll yourself', () => {
    const run = harness()
    run.listeners.get('wheel')?.()
    run.shift(240)
    run.tick(16)
    expect(run.scrolls()).toBe(0)
    expect(run.listeners.size).toBe(0)
  })
})
