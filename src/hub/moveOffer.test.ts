import { describe, expect, it } from 'vitest'
import { moveOffer } from './improvements'

const report = (failed: number, bugs: number) => ({ passed: 13, failed, bugs: Array.from({ length: bugs }, () => ({}) as never) })

describe('moveOffer', () => {
  it('offers Ready for QA or Done after a clean dev test of a ticket still in progress', () => {
    expect(moveOffer(report(0, 0), 'In Progress')).toEqual(['Ready for QA', 'Done'])
    expect(moveOffer(report(0, 0), 'Failed QA')).toEqual(['Ready for QA', 'Done'])
  })

  it('offers nothing when the dev test found bugs or failures', () => {
    expect(moveOffer(report(1, 0), 'In Progress')).toEqual([])
    expect(moveOffer(report(0, 1), 'In Progress')).toEqual([])
    expect(moveOffer(null, 'In Progress')).toEqual([])
  })

  it('offers nothing once the ticket is with QA, done or canceled, or unknown', () => {
    for (const state of ['Ready for QA', 'In QA', 'Done', 'Canceled', null]) expect(moveOffer(report(0, 0), state)).toEqual([])
  })
})
