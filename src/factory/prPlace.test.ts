import { describe, expect, it } from 'vitest'
import { crumbsOf, placeOf, placeParams, prPageTitle, savedTab, shortTitle } from './prPlace'

const at = (query: string, last: string | null = null) => {
  const place = placeOf(new URLSearchParams(query), last)
  return `${place.tab}/${place.claude}/${place.changes}`
}

describe('where a PR link opens', () => {
  it.each([
    ['pr=1', null, 'changes/chat/review'],
    ['pr=1&view=review&step=2', null, 'changes/chat/review'],
    ['pr=1&tab=files', null, 'changes/chat/files'],
    ['pr=1&tab=files&view=review', null, 'changes/chat/review'],
    ['pr=1&mode=files', null, 'changes/chat/files'],
    ['pr=1&tab=console', null, 'claude/chat/review'],
    ['pr=1&tab=cycles', null, 'claude/cycles/review'],
    ['pr=1&tab=claude&show=cycles', null, 'claude/cycles/review'],
    ['pr=1&tab=claude&show=ordering', null, 'claude/ordering/review'],
    ['pr=1&tab=claude', null, 'claude/chat/review'],
    ['pr=1', 'claude:ordering', 'claude/ordering/review'],
    ['pr=1&tab=conversation', null, 'github/chat/review'],
    ['pr=1&tab=explain', null, 'walkthrough/chat/review'],
    ['pr=1&tab=preview', null, 'preview/chat/review'],
    ['pr=1', 'preview', 'preview/chat/review'],
    ['pr=1', 'cycles', 'claude/cycles/review'],
    ['pr=1&view=review', 'console', 'claude/chat/review'],
    ['pr=1', 'nonsense', 'changes/chat/review'],
  ])('%s, last time %s', (query, last, wanted) => expect(at(query, last)).toBe(wanted))

  it('what it writes reads back the same', () => {
    const place = { tab: 'claude', claude: 'cycles', changes: 'files' } as const
    expect(placeOf(placeParams('o/r#1', place, 3), null)).toEqual(place)
    expect(placeOf(new URLSearchParams('pr=1'), savedTab(place))).toMatchObject({ tab: 'claude', claude: 'cycles' })
    expect(placeParams('o/r#1', { ...place, tab: 'changes', changes: 'review' }, 3).get('step')).toBe('3')
  })
})

const pr = (number: number, title: string, parent: number | null, over = {}) => ({ repo: 'o/r', number, title, parent, state: 'open' as const, status: 'ready' as const, bug: false, tickets: ['A-1'], ...over })

describe('the line above the title', () => {
  const stack = [pr(1, 'S1 first', null, { state: 'merged', status: 'merged' }), pr(2, 'S2 second', 1), pr(3, 'S3 third', 2), pr(9, 'Fix', null, { bug: true, tickets: ['A-1', 'A-9'] })]
  it('says the slice, the stack size and the child as next', () => {
    expect(crumbsOf({ ticket: 'A-1', prs: stack }, 'o/r', 2)).toMatchObject({ ticket: 'A-1', text: 'Part 2 of 3', next: { number: 3 } })
  })
  it('counts PRs that have no slice name', () => {
    expect(crumbsOf({ ticket: 'A-1', prs: [pr(1, 'one', null), pr(2, 'two', 1)] }, 'o/r', 2)?.text).toBe('PR 2 of 2')
    expect(crumbsOf({ ticket: 'A-1', prs: [pr(1, 'one', null)] }, 'o/r', 1)).toMatchObject({ text: null, next: null })
  })
  it('names the bug of a bug fix', () => {
    expect(crumbsOf({ ticket: 'A-1', prs: stack }, 'o/r', 9)).toMatchObject({ ticket: 'A-9', text: 'bug fix' })
  })
  it('shortens the title', () => {
    expect(shortTitle('S3 Ad-hoc return flow [ANCR-5737]')).toBe('Ad-hoc return flow')
    expect(shortTitle('[ANCR-1]')).toBe('[ANCR-1]')
  })
})

it('a tab starts with the PR and ends with its project', () => {
  expect(prPageTitle('S3 Ad-hoc return flow [ANCR-5737]', 14737, 'Return an ad-hoc invoice')).toBe('#14737 Ad-hoc return flow · Return an ad-hoc invoice · Software Factory')
  expect(prPageTitle('Small cleanup', 7)).toBe('#7 Small cleanup · Software Factory')
})
