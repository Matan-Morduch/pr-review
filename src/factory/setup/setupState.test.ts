import { describe, expect, it } from 'vitest'
import { changedSetup, opensByItself, readSetup, startStep, stepAfter, toDoAfterSetup } from './setupState'

const NOW = '2026-12-27T10:00:00.000Z'
const fresh = readSetup(null)
const ids = (installed: boolean, state = fresh, linear = false) => toDoAfterSetup(installed, state, linear).map((row) => row.id)

describe('the place in the setup', () => {
  it('starts at the first step, also when the file holds something else', () => {
    expect(fresh).toEqual({ step: 'computer', reached: 'computer', skipped: [], finishedAt: null, leftAt: null, hidden: false })
    expect(readSetup({ step: 'nowhere', skipped: ['slack', 'x'], hidden: 'yes' })).toEqual({ ...fresh, skipped: ['slack'] })
  })
  it('reads back what it saves', () => {
    const state = changedSetup(fresh, { step: 'machines', skipped: { slack: true } }, NOW)
    expect(readSetup(JSON.parse(JSON.stringify(state)))).toEqual(state)
  })
  it('going back keeps the furthest step', () => {
    const back = changedSetup(changedSetup(fresh, { step: 'autopilot' }, NOW), { step: 'connect' }, NOW)
    expect([back.step, back.reached]).toEqual(['connect', 'autopilot'])
  })
  it('knows the step after each one, and none after the last', () => {
    expect([stepAfter('computer'), stepAfter('autopilot'), stepAfter('practice')]).toEqual(['connect', 'practice', null])
  })
  it('what is ready now is no longer skipped, and the others stay', () => {
    const skipped = changedSetup(fresh, { skipped: { linear: true, slack: true } }, NOW)
    expect(changedSetup(skipped, { skipped: { slack: false } }, NOW).skipped).toEqual(['linear'])
  })
  it('opens again at the first step once it was finished', () => {
    const state = changedSetup(fresh, { step: 'practice' }, NOW)
    expect(startStep(state)).toBe('practice')
    expect(startStep(changedSetup(state, { finish: true }, NOW))).toBe('computer')
  })
})

describe('when the setup opens by itself', () => {
  it('only on an installed copy', () => {
    expect(opensByItself(true, fresh)).toBe(true)
    expect(opensByItself(false, fresh)).toBe(false)
  })
  it('not after it was finished or left', () => {
    expect(opensByItself(true, changedSetup(fresh, { finish: true }, NOW))).toBe(false)
    expect(opensByItself(true, changedSetup(fresh, { leave: true }, NOW))).toBe(false)
  })
})

describe('Finish setting up, on Work', () => {
  it('is never there on a copy without the installer', () => expect(ids(false)).toEqual([]))
  it('offers to go on until the setup is finished', () => {
    expect(ids(true)).toEqual(['go-on', 'learn'])
    expect(toDoAfterSetup(true, changedSetup(fresh, { step: 'machines' }, NOW), false)[0].text).toBe('You are at step 3 of 5: More machines.')
  })
  it('lists what was skipped; Linear leaves the list when a key is saved elsewhere', () => {
    const state = changedSetup(fresh, { skipped: { slack: true, linear: true }, finish: true }, NOW)
    expect(ids(true, state)).toEqual(['linear', 'slack', 'learn'])
    expect(ids(true, state, true)).toEqual(['slack', 'learn'])
  })
  it('goes away with Hide this list, and stays away', () => {
    const hidden = changedSetup(fresh, { hide: true }, NOW)
    expect(ids(true, hidden)).toEqual([])
    expect(ids(true, changedSetup(hidden, { finish: true }, NOW))).toEqual([])
  })
})
