import { describe, expect, it } from 'vitest'
import { parsePatch } from '../../lib/diff'
import type { Section } from '../../review/types'
import { START_REVIEW } from '../reviewSettings'
import { countLines, isFoldCandidate, judgeStep, readText, reviewProgress, stepKey, tagLine, withCorrections } from './steps'

const step = (over: Partial<Section> = {}): Section => ({ id: 's1', parentId: null, title: 'Rename', why: '', changedSinceLastCycle: false, keys: { 'src/a.ts': ['k1', 'k2'] }, tag: 'mechanical', ...over })
const proven = { proven: true as const, kind: 'rename' as const, note: 'a → b' }
const judge = (over: Partial<Parameters<typeof judgeStep>[0]> = {}) => judgeStep({ step: step(), proof: proven, settings: START_REVIEW, corrections: {}, stopped: {}, ...over })
const correction = { title: 'Rename', path: 'src/a.ts', was: 'mechanical' as const, at: '2026-12-13T10:00:00Z' }

describe('what a step is shown as', () => {
  it('folds only a mechanical step that is proven', () => {
    expect(judge()).toMatchObject({ label: 'mechanical', folded: true, fold: 'rename', note: 'a → b' })
    expect(judge({ proof: { proven: false, why: 'A number changed.' } })).toMatchObject({ label: 'claimed mechanical', folded: false, note: 'A number changed.' })
    expect(judge({ proof: null })).toMatchObject({ label: 'claimed mechanical', folded: false })
  })
  it('never folds plumbing, logic or a step without a tag, even when a proof would hold', () => {
    for (const tag of ['plumbing', 'logic'] as const) expect(judge({ step: step({ tag }) })).toMatchObject({ label: tag, folded: false })
    expect(judge({ step: step({ tag: undefined }) })).toMatchObject({ label: null, folded: false })
  })
  it('never folds a path from the list, also when only the old place of the file is on it', () => {
    expect(judge({ step: step({ keys: { 'src/a.ts': ['k'], 'go/billing/x.go': ['k'] } }) })).toMatchObject({ folded: false, note: 'Code for billing never folds.' })
    expect(judge({ previousPaths: { 'src/a.ts': 'src/auth/a.ts' } })).toMatchObject({ folded: false })
    expect(isFoldCandidate(step({ keys: { 'go/ledger/x.go': ['k'] } }), START_REVIEW, {})).toBe(false)
  })
  it('opens a kind of fold that hid logic, and everything when folding is off', () => {
    expect(judge({ stopped: { rename: { at: '', pr: '', step: '' } } })).toMatchObject({ label: 'claimed mechanical', folded: false, fold: 'rename' })
    expect(judge({ stopped: { move: { at: '', pr: '', step: '' } } })).toMatchObject({ folded: true })
    expect(judge({ settings: { ...START_REVIEW, foldProven: false } })).toMatchObject({ folded: false })
  })
  it('takes your word that it is logic, also after a new order gave the step another id', () => {
    const corrections = { [stepKey(step())]: correction }
    expect(judge({ step: step({ id: 's7' }), corrections })).toMatchObject({ label: 'logic', folded: false, yours: true })
  })
})

describe('the line under the tabs', () => {
  const diffs = new Map([['src/a.ts', parsePatch('@@ -1,2 +1,6 @@\n+1\n+2\n+3\n+4\n x\n+5')]])
  const keys = (diffs.get('src/a.ts')?.lines ?? []).filter((line) => line.kind === 'add').map((line) => line.key)
  const steps = [step({ keys: { 'src/a.ts': keys.slice(0, 2) } }), step({ id: 's2', keys: { 'src/a.ts': keys.slice(2, 4) } }), step({ id: 's3', tag: 'logic', keys: { 'src/a.ts': keys.slice(4) } })]
  const judgements = [judge({ step: steps[0] }), judge({ step: steps[1], proof: null }), judge({ step: steps[2] })]
  it('counts every changed line once', () => {
    const count = countLines(diffs, steps, judgements, (_path, key) => key === keys[0] || key === keys[4])
    expect(count).toEqual({ total: 5, read: 2, folded: 1, claimed: 2 })
    expect(readText(count)).toBe('You read 2 of 5 lines · 1 line folded, no logic changed · 2 lines open, not proven')
  })
  it('says nothing about folds when there are none', () => expect(readText({ total: 5, read: 0, folded: 0, claimed: 0 })).toBe('You read 0 of 5 lines'))
})

describe('what the order learns', () => {
  it('lists your corrections, newest first', () => {
    const text = withCorrections('# Rules\n', [correction, { ...correction, title: 'Later\nline', at: '2026-12-14T10:00:00Z' }])
    expect(text.startsWith('# Rules\n')).toBe(true)
    expect(text.indexOf('"Later line"')).toBeLessThan(text.indexOf('"Rename"'))
  })
  it('leaves the rules alone without one', () => expect(withCorrections('# Rules\n', [])).toBe('# Rules\n'))
})

describe('the review progress', () => {
  it('says files viewed, lines viewed and files left, with how far along as a share', () => {
    const files = [{ done: 10, total: 10 }, { done: 3, total: 8 }, { done: 0, total: 2 }]
    expect(reviewProgress(files)).toEqual({ text: '1 of 3 files viewed · 13 of 20 lines · 2 files left', share: 0.65 })
  })

  it('adds the folds when there is an order, and says done at the end', () => {
    const count = { total: 20, read: 13, folded: 4, claimed: 1 }
    expect(reviewProgress([{ done: 13, total: 20 }], count).text).toBe('0 of 1 files viewed · 13 of 20 lines · 1 file left · 4 lines folded, no logic changed · 1 line open, not proven')
    expect(reviewProgress([{ done: 5, total: 5 }, { done: 0, total: 0 }])).toEqual({ text: 'All 2 files viewed · 5 of 5 lines', share: 1 })
  })
})

describe('the tag line of a step', () => {
  const judged = { id: 's', tag: 'plumbing' as const, label: 'plumbing' as const, folded: false, fold: null, note: null, yours: false }
  it('says who tagged it and what the tag means, when Claude left no note', () => {
    expect(tagLine(judged)).toBe("Claude's tag · it passes data along or wires things up, with no decisions in it")
    expect(tagLine({ ...judged, tag: 'logic', label: 'logic' })).toBe("Claude's tag · it decides something: read it closely")
  })
  it('keeps the note when there is one, and says folded', () => {
    expect(tagLine({ ...judged, note: 'Only renames.' })).toBe("Claude's tag · Only renames.")
    expect(tagLine({ ...judged, tag: 'mechanical', label: 'mechanical', folded: true, note: 'Same content hash.' })).toBe('Folded · Same content hash.')
    expect(tagLine({ ...judged, tag: 'logic', label: 'logic', yours: true, note: 'Claude called it plumbing. You said it is logic.' })).toBe('Your tag · Claude called it plumbing. You said it is logic.')
  })
})
