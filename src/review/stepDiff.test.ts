import { describe, expect, it } from 'vitest'
import { parsePatch } from '../lib/diff'
import { againKeysOf, contextNumbersOf, declarationIndex, findUses, isSourceKey, sourceKey, stepShowing } from './sections'
import { SOURCE_IDX, stepFile } from './stepDiff'
import type { Section } from './types'

const A = parsePatch(['@@ -3,6 +3,7 @@', ' one', '-two', '+TWO', '+extra', ' three', ' four', ' five', '+six'].join('\n'))
const SOURCE = Array.from({ length: 14 }, (_, position) => `source ${position + 1}`)
const key = (idx: number) => A.lines[idx].key
const section = (id: string, keys: string[], context: [number, number][] = [], path = 'a.go'): Section => ({
  id,
  parentId: null,
  title: id,
  why: '',
  changedSinceLastCycle: false,
  keys: keys.length > 0 ? { 'a.go': keys } : {},
  context: context.map(([start, end]) => ({ path, start, end })),
})
const numbers = (...ranges: [number, number][]) => contextNumbersOf(section('s', [], ranges)).get('a.go')

describe('stepFile', () => {
  it('is the plain scoped diff when the step has no context', () => {
    const built = stepFile(A, [key(7)], undefined, null)
    expect(built.diff.lines.map((line) => line.text)).toEqual(['six'])
    expect(built.again.size).toBe(0)
    expect(built.waitsForSource).toBe(false)
  })

  it('weaves lines seen before and lines outside the diff around the line to review, as one piece', () => {
    const built = stepFile(A, [key(7)], numbers([1, 8], [12, 13]), SOURCE)
    expect(built.diff.hunks).toHaveLength(2)
    expect(built.diff.hunks[0].lines.map((line) => line.newNo)).toEqual([1, 2, 3, null, 4, 5, 6, 7, 8, 9])
    expect(built.diff.hunks[0].lines.map((line) => line.text)).toEqual(['source 1', 'source 2', 'one', 'two', 'TWO', 'extra', 'three', 'four', 'five', 'six'])
    expect(built.diff.hunks[0].header).toBe('lines 1–9')
    expect(built.diff.hunks[1].lines.map((line) => line.text)).toEqual(['source 12', 'source 13'])
    expect(built.diff.hunks[1].header).toBe('lines 12–13')
    expect(built.again.has(key(7))).toBe(false)
    expect(built.again.has(key(2))).toBe(true)
    expect(built.again.has(sourceKey(1))).toBe(true)
    expect(built.diff.lines[0].idx).toBe(SOURCE_IDX + 1)
    expect(new Set(built.diff.lines.map((line) => line.idx)).size).toBe(built.diff.lines.length)
  })

  it('shows a removed line of the function again too, and waits for the source before adding outside lines', () => {
    const built = stepFile(A, [key(7)], numbers([1, 8]), null)
    expect(built.waitsForSource).toBe(true)
    expect(built.diff.lines.map((line) => line.text)).toEqual(['one', 'two', 'TWO', 'extra', 'three', 'four', 'five', 'six'])
    expect(built.again.has(key(1))).toBe(true)
  })

  it('shows a file the PR does not change from its source alone', () => {
    const built = stepFile(undefined, [], new Set([2, 3]), SOURCE)
    expect(built.diff.lines.map((line) => line.key)).toEqual([sourceKey(2), sourceKey(3)])
    expect(built.diff.lines.every((line) => isSourceKey(line.key) && built.again.has(line.key))).toBe(true)
  })

  it('cuts a context range after 400 lines', () => {
    expect(contextNumbersOf(section('s', [], [[1, 5000]])).get('a.go')?.size).toBe(400)
  })
})

describe('drill-in with shown-again lines', () => {
  const diffs = new Map([['a.go', parsePatch(['@@ -1,2 +1,4 @@', '+func Target() {', '+}', ' func Caller() {', '+\tTarget()'].join('\n'))]])
  const lines = diffs.get('a.go')!.lines
  const sections = [section('s1', [lines[3].key], [[1, 2]])]

  it('finds the step that shows an already viewed declaration', () => {
    expect(againKeysOf(sections[0], diffs)).toEqual({ 'a.go': [lines[0].key, lines[1].key] })
    expect(stepShowing(sections, diffs, 'a.go', 1)).toEqual({ sectionId: 's1', key: lines[0].key })
    expect(stepShowing(sections, diffs, 'a.go', 4)).toEqual({ sectionId: 's1', key: lines[3].key })
    expect(declarationIndex(sections, diffs).get('Target')?.[0].sectionId).toBe('s1')
  })

  it('finds a declaration on a line outside the diff, and nothing when no step shows it', () => {
    expect(stepShowing([section('s2', [], [[40, 60]])], diffs, 'a.go', 41)).toEqual({ sectionId: 's2', key: sourceKey(41) })
    expect(stepShowing([section('s3', [lines[3].key])], diffs, 'a.go', 1)).toBeNull()
  })

  it('prefers the step that reviews a line over one that only shows it again', () => {
    const both = [section('shows', [], [[1, 4]]), section('owns', [lines[3].key])]
    expect(stepShowing(both, diffs, 'a.go', 4)?.sectionId).toBe('owns')
    expect(findUses('Target', 'plain', both, diffs).map((use) => use.sectionId)).toEqual(['owns'])
  })
})
