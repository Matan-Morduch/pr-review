import { describe, expect, it } from 'vitest'
import { fullScreenParts } from './fullScreen'

const base = { wanted: true, tab: 'changes' as const, onStep: true, showsFiles: false, explainPage: false, claudeChat: false, sidebarCollapsed: false }

describe('fullScreenParts', () => {
  it('keeps the steps sidebar in full screen on a step', () => {
    expect(fullScreenParts(base)).toMatchObject({ focus: true, changesFocus: true, sideHidden: false })
  })

  it('hides the steps sidebar in full screen once it is collapsed', () => {
    expect(fullScreenParts({ ...base, sidebarCollapsed: true })).toMatchObject({ focus: true, sideHidden: true })
  })

  it('keeps the files sidebar in full screen', () => {
    expect(fullScreenParts({ ...base, onStep: false, showsFiles: true })).toMatchObject({ focus: true, changesFocus: true, sideHidden: false })
  })

  it('is not full screen on the changes tab with neither a step nor files', () => {
    expect(fullScreenParts({ ...base, onStep: false })).toMatchObject({ focus: false, changesFocus: false })
  })

  it('is not full screen when not wanted', () => {
    expect(fullScreenParts({ ...base, wanted: false })).toMatchObject({ focus: false, changesFocus: false, sideHidden: false })
  })

  it('goes full screen on the walkthrough only with a page', () => {
    expect(fullScreenParts({ ...base, tab: 'walkthrough', explainPage: true })).toMatchObject({ focus: true, explainFocus: true, changesFocus: false })
    expect(fullScreenParts({ ...base, tab: 'walkthrough' }).focus).toBe(false)
  })

  it('goes full screen on the claude tab only in the chat', () => {
    expect(fullScreenParts({ ...base, tab: 'claude', claudeChat: true })).toMatchObject({ focus: true, consoleFocus: true, changesFocus: false })
    expect(fullScreenParts({ ...base, tab: 'claude' }).focus).toBe(false)
  })
})
