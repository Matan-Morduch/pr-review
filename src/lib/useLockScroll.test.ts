import { describe, expect, it } from 'vitest'
import { lockScroll } from './useLockScroll'

describe('the page behind open sheets', () => {
  it('scrolls again when the last sheet closes, also when the first one closes first', () => {
    const style = { overflow: 'auto' }
    const first = lockScroll(style)
    const second = lockScroll(style)
    first()
    expect(style.overflow).toBe('hidden')
    second()
    expect(style.overflow).toBe('auto')
  })
})
