import { describe, expect, it } from 'vitest'
import { priorityOf, withPriority } from './priority'

describe('the priority of a project', () => {
  it('is normal until one is chosen', () => {
    expect(priorityOf({}, 'ANCR-1')).toBe('normal')
    expect(priorityOf({ 'ANCR-1': 'high' }, null)).toBe('normal')
  })
  it('lets two projects be high at once', () => {
    const both = withPriority(withPriority({}, 'ANCR-1', 'high'), 'ANCR-2', 'high')
    expect(both).toEqual({ 'ANCR-1': 'high', 'ANCR-2': 'high' })
  })
  it('keeps nothing for normal', () => {
    expect(withPriority({ 'ANCR-1': 'low', 'ANCR-2': 'high' }, 'ANCR-1', 'normal')).toEqual({ 'ANCR-2': 'high' })
  })
  it('reads a damaged value as normal', () => {
    expect(priorityOf({ 'ANCR-1': 'urgent' as never }, 'ANCR-1')).toBe('normal')
  })
})
