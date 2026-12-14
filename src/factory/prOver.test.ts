import { describe, expect, it } from 'vitest'
import { parsePatch } from '../lib/diff'
import type { Section } from '../review/types'
import { changedLater, endingText, endOf, linesInNoStep, mayAsk, offerOf, stateFromGithub } from './prOver'

const diffs = new Map([['a.go', parsePatch('@@ -1,1 +1,4 @@\n one\n+two\n+three\n+four')]])
const keys = (diffs.get('a.go')?.lines ?? []).filter((line) => line.kind === 'add').map((line) => line.key)
const step = (id: string, own: Record<string, string[]>, over: Partial<Section> = {}): Section => ({ id, parentId: null, title: id, why: '', changedSinceLastCycle: false, keys: own, ...over })

describe('a PR that is over', () => {
  it('is merged or closed, never a draft or an unknown state', () => {
    expect(['merged', 'closed', 'open', 'draft', undefined].map(endOf)).toEqual(['merged', 'closed', null, null, null])
  })

  it('is closed also when it was still a draft', () => {
    expect(stateFromGithub({ merged: false, draft: true, state: 'closed' })).toBe('closed')
    expect(stateFromGithub({ merged: false, draft: true, state: 'open' })).toBe('draft')
    expect(stateFromGithub({ merged: true, draft: false, state: 'closed' })).toBe('merged')
  })

  it('offers no review any more and says why a request was never sent', () => {
    expect(offerOf('open')).toMatchObject({ end: null, review: true })
    expect(offerOf('draft').review).toBe(true)
    expect(offerOf('merged')).toEqual({ end: 'merged', review: false, unsent: 'never sent: the PR was merged first' })
    expect(offerOf('closed').unsent).toContain('closed first')
  })

  it('keeps only the rows that are not about its review', () => {
    expect(mayAsk('replies', 'merged')).toBe(false)
    expect(mayAsk('merge-stopped', 'closed')).toBe(false)
    expect(mayAsk('fold-audit', 'merged')).toBe(true)
    expect(mayAsk('replies', 'open')).toBe(true)
    expect(mayAsk('replies', undefined)).toBe(true)
  })

  it('passes by the steps with no line in the final diff, and only when it is over', () => {
    const steps = [step('gone', { 'a.go': ['+:old:0'] }), step('here', { 'a.go': [keys[0], '+:old:0'] }), step('file gone', { 'b.go': ['+:x:0'] }), step('context', {}, { context: [{ path: 'a.go', start: 1, end: 2 }] })]
    expect([...changedLater(offerOf('merged'), steps, diffs)]).toEqual(['gone', 'file gone'])
    expect([...changedLater(offerOf('open'), steps, diffs)]).toEqual([])
    expect([...changedLater(offerOf('merged'), null, diffs)]).toEqual([])
  })

  it('counts the unread lines that no step shows', () => {
    expect(linesInNoStep([step('here', { 'a.go': [keys[0]] })], diffs, {})).toBe(2)
    expect(linesInNoStep([step('here', { 'a.go': [keys[0]] })], diffs, { 'a.go': new Set([keys[1]]) })).toBe(1)
  })

  it('says how it ended with what is known', () => {
    expect(endingText('merged', { by: null, ago: 'yesterday', into: 'master' }, null)).toBe('yesterday · into master')
    expect(endingText('merged', null, null)).toBe('')
    expect(endingText('closed', { by: null, ago: 'yesterday', into: 'master' }, null)).toBe('closed without merging · yesterday')
  })
})
