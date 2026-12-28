import { describe, expect, it } from 'vitest'
import { favoriteKey, moveNextTo, resolveFavorites, toggleFavorite } from './favorites'

describe('moving a row above or below another', () => {
  it('puts it right above or right below the one you dropped it on', () => {
    expect(moveNextTo(['a', 'b', 'c', 'd'], 'd', 'b', 'above')).toEqual(['a', 'd', 'b', 'c'])
    expect(moveNextTo(['a', 'b', 'c', 'd'], 'a', 'c', 'below')).toEqual(['b', 'c', 'a', 'd'])
    expect(moveNextTo(['a', 'b'], 'a', 'a', 'below')).toEqual(['a', 'b'])
    expect(moveNextTo(['a', 'b'], 'x', 'a', 'above')).toEqual(['a', 'b'])
  })
})

describe('Working on now', () => {
  const pr = (number: number, state: string, status = 'review') => ({ repo: 'anchor-g/mono', number, state, status, title: `PR ${number}` })
  const projects = [
    { ticket: 'ANCR-1', prs: [pr(10, 'open'), pr(11, 'merged', 'merged'), pr(12, 'closed', 'closed')], tickets: [{ id: 'ANCR-2', title: 'Sub', prs: [10, 11] }] },
  ] as never

  it('starring adds to the top, starring again removes', () => {
    const one = toggleFavorite([], { kind: 'pr', ref: 'anchor-g/mono#10' })
    const two = toggleFavorite(one, { kind: 'ticket', id: 'ANCR-2' })
    expect(two.map(favoriteKey)).toEqual(['ticket:ANCR-2', 'pr:anchor-g/mono#10'])
    expect(toggleFavorite(two, { kind: 'pr', ref: 'anchor-g/mono#10' }).map(favoriteKey)).toEqual(['ticket:ANCR-2'])
  })

  it('shows favorites in your order, keeps merged PRs, leaves out closed ones and ones it cannot find', () => {
    const items = [
      { kind: 'pr' as const, ref: 'anchor-g/mono#12' },
      { kind: 'pr' as const, ref: 'anchor-g/mono#11' },
      { kind: 'ticket' as const, id: 'ANCR-2' },
      { kind: 'pr' as const, ref: 'anchor-g/mono#99' },
      { kind: 'pr' as const, ref: 'anchor-g/mono#10' },
    ]
    expect(resolveFavorites(items, projects).map((entry) => (entry.kind === 'pr' ? `pr ${entry.pr.number}` : `ticket ${entry.ticket.id} ${entry.prs.length}`))).toEqual(['pr 11', 'ticket ANCR-2 2', 'pr 10'])
  })

  it('a pinned PR that no project has is shown from what GitHub says, in its place, until it is closed', () => {
    const outside = [pr(99, 'open'), pr(98, 'closed', 'closed')] as never
    const items = [98, 99, 10, 97].map((number) => ({ kind: 'pr' as const, ref: `Anchor-G/mono#${number}` }))
    expect(resolveFavorites(items, projects, outside).map((entry) => (entry.kind === 'pr' ? `pr ${entry.pr.number} in ${entry.project}` : ''))).toEqual(['pr 99 in null', 'pr 10 in ANCR-1'])
  })
})
