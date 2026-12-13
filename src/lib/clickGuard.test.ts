import { describe, expect, it } from 'vitest'
import { swallowsClick } from './clickGuard'

describe('swallowsClick', () => {
  it('lets the first click of a button through', () => {
    expect(swallowsClick({ onButton: true, detail: 1, allowsRepeat: false, busy: false })).toBe(false)
  })

  it('swallows the second click of a double click on a button', () => {
    expect(swallowsClick({ onButton: true, detail: 2, allowsRepeat: false, busy: false })).toBe(true)
  })

  it('lets a button that allows repeats take fast clicks', () => {
    expect(swallowsClick({ onButton: true, detail: 3, allowsRepeat: true, busy: false })).toBe(false)
  })

  it('lets keyboard presses through (detail 0)', () => {
    expect(swallowsClick({ onButton: true, detail: 0, allowsRepeat: false, busy: false })).toBe(false)
  })

  it('swallows any click on a button that is still busy', () => {
    expect(swallowsClick({ onButton: true, detail: 1, allowsRepeat: true, busy: true })).toBe(true)
  })

  it('leaves clicks outside buttons alone', () => {
    expect(swallowsClick({ onButton: false, detail: 2, allowsRepeat: false, busy: false })).toBe(false)
  })
})
