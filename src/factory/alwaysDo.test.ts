import { describe, expect, it } from 'vitest'
import { askAgainRequest, canAlways, undoOf } from './alwaysDo'

describe('Always do this for this project', () => {
  it('is offered where the action may run by itself', () => {
    expect((['check-demo', 'feature-check', 'ticket', 'fix', 'handover', 'move', 'next-slices', 'restack'] as const).every((action) => canAlways({ id: `${action}:x:ANCR-1`, project: 'ANCR-1', action }))).toBe(true)
    expect(canAlways({ id: 'run-command:x:ANCR-1', project: 'ANCR-1', action: 'run-command' })).toBe(false)
    expect(canAlways({ id: 'merge:x:ANCR-1', project: 'ANCR-1', action: 'merge' })).toBe(false)
  })
  it('is not offered after a failed check, or without a project', () => {
    expect(canAlways({ id: 'check-failed:ANCR-1:ANCR-9', project: 'ANCR-1', action: 'fix' })).toBe(false)
    expect(canAlways({ id: 'investigate:alert:standalone', project: 'standalone', action: 'investigate' })).toBe(false)
  })
  it('reads the undo of an answer, and nothing else as one', () => {
    const undo = askAgainRequest('ANCR-1', 'ticket')
    expect(undoOf({ text: 'x', undo })).toEqual(undo)
    for (const answer of [null, 'x', {}, { undo: null }, { undo: { method: 'POST', path: 'https://else.example' } }]) expect(undoOf(answer)).toBeNull()
  })
})
