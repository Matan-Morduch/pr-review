import { describe, expect, it } from 'vitest'
import { PANES, storedWidth, widthAt } from './paneWidth'

describe('widthAt', () => {
  it('measures the sidebar from the left edge', () => {
    expect(widthAt('side', 300, 1600)).toBe(300)
  })

  it('measures the chat from the right edge', () => {
    expect(widthAt('chat', 1100, 1600)).toBe(500)
  })

  it('keeps a pane no narrower than its minimum', () => {
    expect(widthAt('side', 40, 1600)).toBe(PANES.side.min)
  })

  it('leaves room for the reading column', () => {
    expect(widthAt('chat', 10, 1600)).toBe(1600 - 480)
  })
})

describe('storedWidth', () => {
  it('reads a saved width', () => {
    expect(storedWidth('side', '400')).toBe(400)
  })

  it('ignores a missing or broken value', () => {
    expect(storedWidth('side', null)).toBe(null)
    expect(storedWidth('side', 'wide')).toBe(null)
  })

  it('clamps an old value that is now too small', () => {
    expect(storedWidth('chat', '50')).toBe(PANES.chat.min)
  })
})
