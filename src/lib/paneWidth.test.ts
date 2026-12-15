import { describe, expect, it } from 'vitest'
import { PANES, storedWidth, widthAt } from './paneWidth'

describe('widthAt', () => {
  it('measures the drawer from the left edge', () => {
    expect(widthAt('drawer', 420, 1600)).toBe(420)
    expect(widthAt('side', 300, 1600)).toBe(300)
  })

  it('measures the inspector from the right edge', () => {
    expect(widthAt('inspector', 1100, 1600)).toBe(500)
    expect(widthAt('chat', 1100, 1600)).toBe(500)
  })

  it('keeps a pane no narrower than its minimum', () => {
    expect(widthAt('drawer', 40, 1600)).toBe(PANES.drawer.min)
  })

  it('leaves room for the reading column', () => {
    expect(widthAt('inspector', 10, 1600)).toBe(1600 - 480)
  })
})

describe('storedWidth', () => {
  it('reads a saved width', () => {
    expect(storedWidth('drawer', '400')).toBe(400)
  })

  it('ignores a missing or broken value', () => {
    expect(storedWidth('drawer', null)).toBe(null)
    expect(storedWidth('drawer', 'wide')).toBe(null)
  })

  it('clamps an old value that is now too small', () => {
    expect(storedWidth('inspector', '50')).toBe(PANES.inspector.min)
  })
})
