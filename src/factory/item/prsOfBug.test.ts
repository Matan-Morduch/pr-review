import { describe, expect, it } from 'vitest'
import type { BugPr } from '../itemTypes'
import { splitBugPrs } from './prsOfBug'

const pr = (number: number, state: BugPr['state']): BugPr => ({ number, title: `pr ${number}`, href: '', state, author: null })

describe('the pull requests of a bug', () => {
  it('show the open and merged ones and fold the ones closed without merging', () => {
    expect(splitBugPrs([pr(1, 'open'), pr(2, 'merged'), pr(3, 'closed')])).toEqual({ shown: [pr(1, 'open'), pr(2, 'merged')], closed: [pr(3, 'closed')] })
  })
  it('show the closed ones when there is nothing else', () => {
    expect(splitBugPrs([pr(3, 'closed')])).toEqual({ shown: [pr(3, 'closed')], closed: [] })
  })
})
