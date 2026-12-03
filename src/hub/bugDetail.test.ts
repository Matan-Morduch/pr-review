import { describe, expect, it } from 'vitest'
import { sameDetail, withKept } from './bugDetail'
import type { BugDetail } from './hub'

const bug = (id: string, description = 'text'): BugDetail => ({ id, title: `Bug ${id}`, url: '', state: 'Failed QA', description, creator: null, assignee: null, createdAt: '', comments: [] })

describe('tickets kept for the next time a bug is opened', () => {
  it('keeps the newest ones and drops the oldest when there are too many', () => {
    const kept = withKept(withKept(withKept({}, bug('A-1'), 1, 2), bug('A-2'), 2, 2), bug('A-3'), 3, 2)
    expect(Object.keys(kept).sort()).toEqual(['A-2', 'A-3'])
  })

  it('replaces the kept copy of the same ticket', () => {
    expect(withKept(withKept({}, bug('A-1', 'old'), 1), bug('A-1', 'new'), 2)['A-1'].bug.description).toBe('new')
  })

  it('knows when a fresh copy says the same as the kept one, so the screen is left alone', () => {
    expect(sameDetail(bug('A-1'), bug('A-1'))).toBe(true)
    expect(sameDetail(bug('A-1'), bug('A-1', 'edited'))).toBe(false)
  })
})
