import { describe, expect, it } from 'vitest'
import { estimateFileHeight, LAZY_FROM_FILES, shouldLazyLoad } from './lazyFiles'

describe('mounting the files of a big PR as you scroll', () => {
  it('only big PRs mount their files lazily', () => {
    expect(shouldLazyLoad(LAZY_FROM_FILES)).toBe(false)
    expect(shouldLazyLoad(LAZY_FROM_FILES + 1)).toBe(true)
    expect(shouldLazyLoad(351)).toBe(true)
  })

  it('keeps room for a file that is not mounted yet, so the page does not jump', () => {
    expect(estimateFileHeight(0, false)).toBe(40)
    expect(estimateFileHeight(100, false)).toBe(40 + 100 * 24)
    expect(estimateFileHeight(100, true)).toBe(40)
  })
})
