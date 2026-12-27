import { describe, expect, test } from 'vitest'
import { DEMO_CHECK_ASK, choiceEvent, demoCheckOf, featureDoneUnlessSkipped, parseDemoCheckAdvice, skipEvent, skipKeyOf, verifySkipOf } from './featureCheck'
import { NO_MARKS, type ItemMarks } from './itemWorld'

const marks = (over: Partial<ItemMarks> = {}): ItemMarks => ({ ...NO_MARKS, ...over })
const MERGED = '2026-12-10T10:00:00.000Z'
const BEFORE = '2026-12-09T10:00:00.000Z'
const AFTER = '2026-12-11T10:00:00.000Z'

describe('the setting of the whole-feature check', () => {
  test('it is on until Matan turns it off, whatever Claude suggests', () => {
    expect(demoCheckOf(marks(), 'AB-1', null)).toEqual({ on: true, chosen: null, advice: null })
    expect(demoCheckOf(marks(), 'AB-1', { on: false, why: 'backend refactor' })).toEqual({ on: true, chosen: null, advice: { on: false, why: 'backend refactor' } })
  })

  test("Matan's choice wins over the suggestion", () => {
    const off = { on: false, at: BEFORE, why: 'no behavior change' }
    expect(demoCheckOf(marks({ featureChecks: { 'feature:AB-1': off } }), 'ab-1', { on: true, why: 'new screens' })).toEqual({ on: false, chosen: off, advice: { on: true, why: 'new screens' } })
    const on = { on: true, at: BEFORE, why: '' }
    expect(demoCheckOf(marks({ featureChecks: { 'feature:AB-1': on } }), 'AB-1', { on: false, why: 'x' }).on).toBe(true)
  })
})

describe('when Verify is skipped', () => {
  test('nothing is skipped by default, nor for a PR that is not merged', () => {
    expect(verifySkipOf(marks(), 'AB-1', MERGED)).toBeNull()
    expect(verifySkipOf(marks({ featureChecks: { 'feature:AB-1': { on: false, at: BEFORE, why: '' } } }), 'AB-1', null)).toBeNull()
  })

  test('Off skips it from the later of the merge and the choice, and says why', () => {
    expect(verifySkipOf(marks({ featureChecks: { 'feature:AB-1': { on: false, at: BEFORE, why: 'backend refactor' } } }), 'AB-1', MERGED)).toEqual({ at: MERGED, why: 'backend refactor', by: 'setting' })
    expect(verifySkipOf(marks({ featureChecks: { 'feature:AB-1': { on: false, at: AFTER, why: '' } } }), 'AB-1', MERGED)).toEqual({ at: AFTER, why: '', by: 'setting' })
  })

  test('your skip counts for what was merged before it, not for a PR merged later', () => {
    const skipped = marks({ skippedChecks: { 'feature:AB-1': AFTER }, skipNotes: { 'feature:AB-1': 'pure refactor' } })
    expect(verifySkipOf(skipped, 'AB-1', MERGED)).toEqual({ at: AFTER, why: 'pure refactor', by: 'you' })
    expect(verifySkipOf(marks({ skippedChecks: { 'feature:AB-1': BEFORE } }), 'AB-1', MERGED)).toBeNull()
    expect(verifySkipOf(marks({ skippedChecks: { 'feature:AB-1': AFTER } }), 'AB-1', MERGED)).toEqual({ at: AFTER, why: '', by: 'you' })
  })

  test('On again brings the check back', () => {
    expect(verifySkipOf(marks({ featureChecks: { 'feature:AB-1': { on: true, at: AFTER, why: '' } } }), 'AB-1', MERGED)).toBeNull()
  })

  test('Autopilot does not start a check that is skipped', () => {
    const done = { at: MERGED, prs: 2 }
    expect(featureDoneUnlessSkipped(done, marks(), 'AB-1')).toBe(done)
    expect(featureDoneUnlessSkipped(done, marks({ featureChecks: { 'feature:AB-1': { on: false, at: BEFORE, why: '' } } }), 'AB-1')).toBeNull()
    expect(featureDoneUnlessSkipped(done, marks({ skippedChecks: { 'feature:AB-1': AFTER } }), 'AB-1')).toBeNull()
    expect(featureDoneUnlessSkipped(null, marks(), 'AB-1')).toBeNull()
  })
})

test('a feature keeps its skip under its ticket; a bug keeps the key it had', () => {
  expect(skipKeyOf({ id: 'feature:AB-1', kind: 'feature', ticket: 'AB-1', workId: 'w-1' })).toBe('feature:AB-1')
  expect(skipKeyOf({ id: 'bug:AB-2', kind: 'bug', ticket: 'AB-2', workId: 'w-2' })).toBe('work:w-2')
  expect(skipKeyOf({ id: 'bug:AB-2', kind: 'bug', ticket: 'AB-2', workId: null })).toBe('bug:AB-2')
})

test('the log says what was skipped and why', () => {
  expect(skipEvent('feature', 'pure refactor')).toBe('Skipped the test of the whole feature on demo: pure refactor')
  expect(skipEvent('feature', '')).toBe('Skipped the test of the whole feature on demo')
  expect(skipEvent('bug', 'ignored')).toBe('Skipped the test on demo')
  expect(choiceEvent(false, 'backend refactor')).toBe('Test the whole feature on demo: Off · backend refactor')
  expect(choiceEvent(true, '')).toBe('Test the whole feature on demo: On')
})

describe("Claude's suggestion in the plan", () => {
  test('reads it from the answer of the plan step', () => {
    expect(parseDemoCheckAdvice('done\n{"audits": [], "demoCheck": {"on": false, "why": "Backend refactor, no behavior change"}}')).toEqual({ on: false, why: 'Backend refactor, no behavior change' })
    expect(parseDemoCheckAdvice('{"demoCheck": {"on": true, "why": "new screens"}}')).toEqual({ on: true, why: 'new screens' })
  })

  test('no suggestion when it is missing or not a yes or no', () => {
    expect(parseDemoCheckAdvice('{"audits": []}')).toBeNull()
    expect(parseDemoCheckAdvice('{"demoCheck": {"on": "maybe"}}')).toBeNull()
    expect(parseDemoCheckAdvice('no json')).toBeNull()
  })

  test('the plan prompt asks for it', () => {
    expect(DEMO_CHECK_ASK()).toContain('"demoCheck"')
  })
})
