import { describe, expect, it } from 'vitest'
import { projectPrNote } from './drawerView'

describe('project row in the drawer', () => {
  it('says how many PRs show when the filter hides some', () => {
    expect(projectPrNote(3, 3)).toBe('3 PRs')
    expect(projectPrNote(1, 1)).toBe('1 PR')
    expect(projectPrNote(2, 43)).toBe('2 of 43 PRs')
  })

  it('says plainly when the filter hides all of them, so nothing opens empty', () => {
    expect(projectPrNote(0, 43)).toBe('all 43 hidden')
    expect(projectPrNote(0, 0)).toBe('no PRs yet')
  })
})
