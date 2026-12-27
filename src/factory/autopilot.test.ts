import { describe, expect, it } from 'vitest'
import { type ActionId, ACTIONS, cleanLevels, decide, type DecideContext, type Decision, type Level, levelsOfToday, newLevels, storedLevels } from './autopilot'

const context = (level: Partial<Record<ActionId, Level>> = {}, over: Partial<DecideContext> = {}): DecideContext => ({ policy: { on: true, levels: { ...newLevels(), ...level } }, paused: false, ...over })
const off = { on: false, levels: newLevels() }
const RUN: Decision = { do: 'run' }
const ASK: Decision = { do: 'propose', why: 'level' }
const skip = (why: string) => ({ do: 'skip', why })

describe('the table', () => {
  it('starts new projects with reads by itself and writes asking', () => {
    expect(newLevels()).toEqual({ investigate: 'self', 'check-demo': 'self', 'feature-check': 'ask', scan: 'self', fix: 'ask', ticket: 'ask', handover: 'ask', move: 'ask', 'run-command': 'ask', 'ticket-fix': 'self', 'rollout-retry': 'self', 'next-slices': 'ask', restack: 'ask', prepare: 'self', 'preview-test': 'self', merge: 'never' })
  })

  it('keeps what auto did for an existing project, and the manual way for one with auto off', () => {
    expect(levelsOfToday(true)).toEqual({ investigate: 'self', 'check-demo': 'self', 'feature-check': 'self', scan: 'self', fix: 'self', ticket: 'self', handover: 'self', move: 'self', 'run-command': 'ask', 'ticket-fix': 'self', 'rollout-retry': 'self', 'next-slices': 'ask', restack: 'self', prepare: 'self', 'preview-test': 'self', merge: 'never' })
    expect(levelsOfToday(false)).toEqual(newLevels())
  })

  it('refuses levels a row does not allow', () => {
    expect(cleanLevels({ merge: 'self', 'run-command': 'self', fix: 'self', ticket: 'maybe', scan: 'ask', hack: 'self' }, newLevels())).toEqual({ ...newLevels(), fix: 'self' })
    expect(cleanLevels(null, newLevels())).toEqual(newLevels())
  })

  it('a table saved before the preview test existed does what it does for a check on demo', () => {
    const without = (levels: Partial<Record<ActionId, Level>>) => Object.fromEntries(Object.entries({ ...newLevels(), ...levels }).filter(([id]) => id !== 'preview-test'))
    expect(storedLevels(without({ 'check-demo': 'ask' }))['preview-test']).toBe('ask')
    expect(storedLevels(without({ 'check-demo': 'never' }))['preview-test']).toBe('never')
    expect(storedLevels(without({}))['preview-test']).toBe('self')
    expect(storedLevels({ ...newLevels(), 'check-demo': 'ask', 'preview-test': 'never' })['preview-test']).toBe('never')
  })

  it('every row starts at a level it allows', () => {
    for (const row of ACTIONS) expect(row.levels).toContain(row.start)
  })
})

describe('decide', () => {
  it.each<[string, ActionId, DecideContext, unknown]>([
    ['reads by itself', 'investigate', context(), RUN],
    ['asks before a write', 'fix', context(), ASK],
    ['runs a promoted write', 'fix', context({ fix: 'self' }), RUN],
    ['never', 'handover', context({ handover: 'never' }), skip('never')],
    ['never merges', 'merge', context({ merge: 'self' }), skip('never')],
    ['never runs a command by itself, whatever is stored', 'run-command', context({ 'run-command': 'self' }), ASK],
    ['switch off', 'investigate', context({}, { policy: off }), skip('off')],
    ['a chain of your click goes on with the switch off', 'ticket-fix', context({}, { policy: off }), RUN],
    ['a chain can be set to ask', 'ticket-fix', context({ 'ticket-fix': 'ask' }), ASK],
    ['a hold stops a fix', 'fix', context({ fix: 'self' }, { held: true }), skip('hold')],
    ['a hold stops even a clicked move', 'move', context({}, { held: true, clicked: true }), skip('hold')],
    ['a hold does not stop the check of your part', 'check-demo', context({}, { held: true }), RUN],
    ['a failed check asks again', 'fix', context({ fix: 'self' }, { failedChecks: 1 }), { do: 'propose', why: 'failed-check' }],
    ['stops after three tries', 'fix', context({}, { failedChecks: 3 }), skip('tries')],
    ['paused', 'investigate', context({}, { paused: true }), skip('paused')],
    ['paused stops a chain too', 'rollout-retry', context({}, { paused: true }), skip('paused')],
    ['asking starts nothing, so a pause does not hide it', 'fix', context({}, { paused: true }), ASK],
    ['the next slices ask first', 'next-slices', context(), ASK],
    ['the next slices of a build you started ask with the switch off too', 'next-slices', context({}, { policy: off }), ASK],
    ['the next slices start by itself when set so, with the switch off too', 'next-slices', context({ 'next-slices': 'self' }, { policy: { on: false, levels: { ...newLevels(), 'next-slices': 'self' } } }), RUN],
    ['the next slices set to never wait for your click', 'next-slices', context({ 'next-slices': 'never' }), skip('never')],
    ['what you clicked needs no second yes', 'move', context({ move: 'ask' }, { clicked: true, policy: off }), RUN],
  ])('%s', (_name, action, given, expected) => expect(decide(action, given)).toEqual(expected))
})
