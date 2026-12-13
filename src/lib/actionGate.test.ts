import { describe, expect, it } from 'vitest'
import { createGate, runGated } from './actionGate'

const later = () => {
  let settle: () => void = () => undefined
  let fail: (reason: unknown) => void = () => undefined
  const promise = new Promise<void>((resolve, reject) => {
    settle = resolve
    fail = reject
  })
  return { promise, settle, fail }
}

describe('runGated', () => {
  it('runs a sync action and leaves the gate open', () => {
    const gate = createGate()
    let runs = 0
    runGated(gate, () => {
      runs += 1
    })
    runGated(gate, () => {
      runs += 1
    })
    expect(runs).toBe(2)
    expect(gate.busy()).toBe(false)
  })

  it('keeps the gate shut while an async action runs and ignores clicks meanwhile', async () => {
    const gate = createGate()
    const work = later()
    let runs = 0
    const done = runGated(gate, () => {
      runs += 1
      return work.promise
    })
    expect(gate.busy()).toBe(true)
    expect(runGated(gate, () => {
      runs += 1
    })).toBeNull()
    expect(runs).toBe(1)
    work.settle()
    await done
    expect(gate.busy()).toBe(false)
  })

  it('opens the gate again when the action fails', async () => {
    const gate = createGate()
    const work = later()
    const done = runGated(gate, () => work.promise)
    work.fail(new Error('nope'))
    await done
    expect(gate.busy()).toBe(false)
  })

  it('opens the gate again when the action throws synchronously', () => {
    const gate = createGate()
    expect(() =>
      runGated(gate, () => {
        throw new Error('boom')
      }),
    ).toThrow('boom')
    expect(gate.busy()).toBe(false)
  })

  it('tells a listener when busy changes', async () => {
    const seen: boolean[] = []
    const gate = createGate((busy) => seen.push(busy))
    const work = later()
    const done = runGated(gate, () => work.promise)
    work.settle()
    await done
    expect(seen).toEqual([true, false])
  })
})
