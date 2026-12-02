import { describe, expect, it } from 'vitest'
import { parsePatch } from '../lib/diff'
import { labelPrompt } from '../lib/transcript'
import { setViewed } from '../lib/viewed'
import { checkOrder, keptOrder, mergePlacement, placePrompt, placeUnsorted, repairOvershot, repairPrompt } from './orderCheck'
import { assignSections, snapshotKeys, UNSORTED_ID } from './sections'
import type { Section } from './types'

const step = (id: string, title: string, keys: Record<string, string[]>, more: Partial<Section> = {}): Section => ({
  id,
  parentId: null,
  title,
  why: '',
  changedSinceLastCycle: false,
  keys,
  ...more,
})
const withoutWayIn = (sections: Section[]) => checkOrder(sections).filter((finding) => !finding.includes('no way in'))
const many = (count: number) => Array.from({ length: count }, (_, position) => `k${position}`)

describe('checkOrder', () => {
  it('passes a clean order', () => {
    const reached = { calledBy: ['Handler.Put (h.go, unchanged)'] }
    expect(checkOrder([step('s1', 'PriceSourceChange', { 'a.go': many(30), 'a_test.go': many(20) }, reached), step('s2', 'NewBigThing', { 'b.go': many(12) }, reached)])).toEqual([])
  })

  it('finds unsorted lines, lone constructors, split builder files, tests-only steps and split functions', () => {
    const findings = withoutWayIn([
      step('s1', 'pricing.NewPriceInputs', { 'a.go': many(4) }),
      step('s2', 'Test builder: APricingSetup', { 'x/pricing-setup-builder.go': many(30) }),
      step('s3', 'Test builder: ARandomImportSetup', { 'x/pricing-setup-builder.go': ['other'] }),
      step('s4', 'refuseInvalidMatches → tests', { 'a_test.go': many(15) }),
      step('s5', 'rematched', { 'a_test.go': ['t1'] }),
      step('s6', 'rematched', { 'a.go': ['c1'] }),
      step('s7', 'withStale', { 'a_test.go': ['t2'] }, { context: [{ path: 'a.go', start: 1, end: 9 }] }),
      step(UNSORTED_ID, 'Unsorted changes', { 'x/a.go': many(11) }),
    ])
    expect(findings).toHaveLength(6)
    expect(findings[0]).toContain('11 changed lines are in no section, in a.go')
    expect(findings[1]).toContain('"pricing.NewPriceInputs" is a constructor')
    expect(findings[2]).toContain('"refuseInvalidMatches → tests" holds only tests')
    expect(findings[3]).toContain('"rematched" holds only tests')
    expect(findings[4]).toContain('pricing-setup-builder.go is split over 2 sections')
    expect(findings[5]).toContain('2 sections are all titled "rematched"')
  })

  it('writes a repair request the console folds to one line', () => {
    const prompt = repairPrompt(['one', 'two'], true)
    expect(prompt).toContain('- one\n- two')
    expect(prompt).toContain('"kind":"code"')
    expect(labelPrompt(prompt)).toBe('Order repair request')
  })
})

describe('placing new lines into a standing order', () => {
  const before = new Map([['a.go', parsePatch(['@@ -1,3 +1,5 @@', ' keep', '+alpha', '+beta', ' mid', '+gamma'].join('\n'))]])
  const plans = [
    { id: 'p1', parent: null, title: 'Alpha', calledBy: [], kind: 'code' as const, defines: [], why: 'does alpha', ranges: [{ path: 'a.go', start: 2, end: 3 }], context: [{ path: 'a.go', start: 1, end: 1 }, { path: 'other.go', start: 5, end: 9 }] },
    { id: 'p2', parent: 'p1', title: 'Gamma', calledBy: [], kind: 'code' as const, defines: [], why: 'does gamma', ranges: [{ path: 'a.go', start: 5, end: 5 }], context: [] },
  ]
  const sections = assignSections(plans, before, {}, null)
  const orderedKeys = snapshotKeys(before)
  const after = new Map([['a.go', parsePatch(['@@ -1,3 +1,7 @@', ' keep', '+alpha', '+beta', '+fresh', ' mid', '+gamma', '+tail'].join('\n'))]])

  it('keeps every step with the lines it still has and lists only the new lines', () => {
    const kept = keptOrder(sections, after, {}, orderedKeys)
    expect(kept.plans.map((plan) => [plan.id, plan.parent, plan.title])).toEqual([['s1', null, 'Alpha'], ['s2', 's1', 'Gamma']])
    expect(kept.plans[0].ranges).toEqual([{ path: 'a.go', start: 2, end: 2 }])
    expect(kept.plans[0].context).toEqual([{ path: 'other.go', start: 5, end: 9 }])
    expect(kept.unplaced).toEqual([{ path: 'a.go', ranges: [[3, 4], [6, 7]] }])
  })

  it('has nothing to place when no commit changed the lines, and leaves viewed lines out', () => {
    const same = keptOrder(sections, before, {}, orderedKeys)
    expect(same.unplaced).toEqual([])
    expect(same.plans[0].context).toHaveLength(2)
    const viewed = setViewed({}, 'a.go', [before.get('a.go')!.lines[1].key], true)
    expect(keptOrder(sections, before, viewed, orderedKeys).plans[0].ranges).toEqual([{ path: 'a.go', start: 3, end: 3 }])
  })

  it('adds lines to an existing step and puts a new step after the subtree of the step it follows', () => {
    const kept = keptOrder(sections, after, {}, orderedKeys)
    const answer = '```json\n{"sections":[{"id":"s1","context":[{"path":"a.go","start":1,"end":1}],"ranges":[{"path":"a.go","start":3,"end":4}]},{"id":"s2","ranges":[{"path":"a.go","start":6,"end":6}]},{"id":"n1","after":"s1","parent":null,"title":"Tail","what":"does tail","ranges":[{"path":"a.go","start":7,"end":7}]}]}\n```'
    const merged = mergePlacement(kept.plans, answer)
    expect(merged.map((plan) => plan.id)).toEqual(['s1', 's2', 'n1'])
    expect(merged[0].context).toEqual([{ path: 'a.go', start: 1, end: 1 }])
    const placed = assignSections(merged, after, {}, null)
    expect(placed.map((section) => [section.id, section.title, section.parentId])).toEqual([['s1', 'Alpha', null], ['s2', 'Gamma', 's1'], ['s3', 'Tail', null]])
    expect(placed.some((section) => section.id === UNSORTED_ID)).toBe(false)
    expect(withoutWayIn(placed)).toEqual([])
  })

  it('puts a new callee right after its caller, and a step with after null first', () => {
    const kept = keptOrder(sections, after, {}, orderedKeys).plans
    const answer = JSON.stringify({ sections: [{ id: 'n1', after: 's1', parent: 's1', title: 'Child', ranges: [] }, { id: 'n2', after: null, parent: null, title: 'First', ranges: [] }] })
    expect(mergePlacement(kept, answer).map((plan) => plan.id)).toEqual(['n2', 's1', 'n1', 's2'])
  })

  it('writes a place request the console folds to one line', () => {
    const pr = { repo: 'o/r', number: 7, title: 'T', baseRef: 'main', headRef: 'feat', headSha: 'abc', worktree: '/w' }
    const prompt = placePrompt(pr, keptOrder(sections, after, {}, orderedKeys), 3, 'RULES', null)
    expect(prompt).toContain('- s1 "Alpha" — a.go: 2')
    expect(prompt).toContain('- s2 (called by s1) "Gamma" — no lines left')
    expect(prompt).toContain('- a.go: 3-4, 6-7')
    expect(labelPrompt(prompt)).toBe('Place new lines · cycle 3')
  })
})

describe('order check, second round', () => {
  const way = { calledBy: ['Seller saves → PUT /x → Handler.Put (h.go, unchanged)'] }

  it('asks for different titles instead of a merge when a title repeats', () => {
    const findings = checkOrder([step('s1', 'PriceBuilder', { 'a.go': many(30) }, way), step('s2', 'PriceBuilder', { 'a.go': ['z'] }, way)])
    expect(findings).toHaveLength(1)
    expect(findings[0]).toContain('title each one `Type.Method`')
    expect(findings[0]).not.toContain('one function is one section')
  })

  it('finds a small plumbing step, a huge step of several functions and a root with no way in', () => {
    const findings = checkOrder([
      step('s1', 'RunPricesHandler — plumbing', { 'h.go': many(14) }),
      step('s2', 'PriceBuilder', { 'h.go': many(300) }, { ...way, defines: ['Apply', 'buildAll', 'rebuildServices', 'priceInputsOf'] }),
      step('s3', 'RefuseWhenClosed', { 'gate.go': many(20), 'gate_test.go': many(20) }),
    ])
    expect(findings).toHaveLength(3)
    expect(findings[0]).toContain('plumbing section of only 14 lines')
    expect(findings[1]).toContain('has 300 lines and declares 4 names')
    expect(findings[2]).toContain('"RefuseWhenClosed" is a root with no way in')
  })

  it('leaves alone roots that are no flow, callees, approvals and one long function', () => {
    expect(
      checkOrder([
        step('s1', 'Split', { 'a.go': many(300) }, { ...way, defines: ['Split'] }),
        step('s2', 'helper', { 'a.go': ['h'] }, { parentId: 's1' }),
        step('s3', 'Thing — approve the shape', { 'a.go': ['t'] }, { kind: 'approval' }),
        step('s4', 'Migration 000624 → table', { 'm.up.sql': many(19) }),
        step('s5', 'Wiring', { 'repos.go': many(12) }),
        step('s6', 'Test builder: AThing', { 'thing-builder.go': many(40) }),
        step('s7', 'Thing — plumbing', { 'a.go': many(45) }),
      ]),
    ).toEqual([])
  })

  it('gives a few unsorted lines to the step holding the nearest line of the same file', () => {
    const diffs = new Map([['a.go', parsePatch(['@@ -1,1 +1,6 @@', '+one', '+two', '+three', ' mid', '+four', '+five'].join('\n'))]])
    const lines = diffs.get('a.go')!.lines
    const sections = [
      step('s1', 'First', { 'a.go': [lines[0].key] }),
      step('s2', 'Second', { 'a.go': [lines[5].key], 'b.go': ['x'] }),
      step(UNSORTED_ID, 'Unsorted changes', { 'a.go': [lines[1].key, lines[4].key], 'c.go': ['lonely'] }),
    ]
    const result = placeUnsorted(sections, diffs)
    expect(result.placed).toBe(2)
    expect(result.sections[0].keys).toEqual({ 'a.go': [lines[0].key, lines[1].key] })
    expect(result.sections[1].keys).toEqual({ 'a.go': [lines[5].key, lines[4].key], 'b.go': ['x'] })
    expect(result.sections[2].keys).toEqual({ 'c.go': ['lonely'] })
  })

  it('drops the Unsorted step when every line found a home, and leaves a big one to Claude', () => {
    const diffs = new Map([['a.go', parsePatch(['@@ -1,1 +1,2 @@', '+one', '+two'].join('\n'))]])
    const lines = diffs.get('a.go')!.lines
    const placed = placeUnsorted([step('s1', 'First', { 'a.go': [lines[0].key] }), step(UNSORTED_ID, 'Unsorted changes', { 'a.go': [lines[1].key] })], diffs)
    expect(placed.sections.map((section) => section.id)).toEqual(['s1'])
    const big = [step('s1', 'First', { 'a.go': [lines[0].key] }), step(UNSORTED_ID, 'Unsorted changes', { 'a.go': many(11) })]
    expect(placeUnsorted(big, diffs)).toEqual({ sections: big, placed: 0 })
  })

  it('says a repair overshot when the step count moved by more than its findings', () => {
    const entry = { id: 'r', pr: 'p', cycle: 1, reason: '', typesFirst: true, headSha: '', sessionId: '', pendingFiles: 1, pendingLines: 1, startedAt: '', status: 'done' as const, mode: 'repair' as const, findingsBefore: 1 }
    expect(repairOvershot({ ...entry, stepsBefore: 32, sections: 22 })).toBe(true)
    expect(repairOvershot({ ...entry, stepsBefore: 27, sections: 26 })).toBe(false)
    expect(repairOvershot({ ...entry, stepsBefore: 32, sections: 22, kept: 'first' })).toBe(false)
    expect(repairOvershot({ ...entry, mode: undefined, stepsBefore: 32, sections: 22 })).toBe(false)
  })
})
