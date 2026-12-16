import { describe, expect, it } from 'vitest'
import { designReadOf, unreadDesign } from './work'

const canvas = (url: string, addedAt: string) => ({ url, kind: 'canvas' as const, addedAt, sentAt: null })
const linear = { url: 'https://linear.app/x/issue/ANCR-1', kind: 'linear' as const, addedAt: '2026-12-16T10:00:00.000Z', sentAt: null }

describe('the design links Claude has not read', () => {
  it('are every canvas link while the design was never read', () => {
    expect(unreadDesign({ links: [linear, canvas('c1', '2026-12-16T10:00:00.000Z')], designReadAt: null })).toEqual(['c1'])
  })
  it('are the canvas links added after the last read', () => {
    expect(unreadDesign({ links: [canvas('c1', '2026-12-16T10:00:00.000Z'), canvas('c2', '2026-12-16T12:00:00.000Z')], designReadAt: '2026-12-16T11:00:00.000Z' })).toEqual(['c2'])
  })
  it('are none without a canvas link', () => {
    expect(unreadDesign({ links: [linear], designReadAt: null })).toEqual([])
  })
})

describe('reading the design', () => {
  it('reads the ticket again after the design of a feature, the same as Read it again', () => {
    expect(designReadOf({ id: 'w-1', kind: 'ticket' }, 'anchor-mac')).toEqual({ step: 'design', thenUnderstand: true })
  })
  it('goes on with the conversation after the design of an idea or a task', () => {
    expect(designReadOf({ id: 'w-1', kind: 'task' }, 'anchor-mac')).toMatchObject({ step: 'design', then: { step: 'ask', text: expect.stringContaining('~/.pr-review/work/w-1/design') } })
  })
})
