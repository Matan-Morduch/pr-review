import { describe, expect, it } from 'vitest'
import { prId } from './ids'
import { stackGraph, type StackPr } from './stackGraph'

const REPO = 'anchor-g/mono'
const id = (number: number) => prId(REPO, number)
const pr = (number: number, parent: number | null, extra: Partial<StackPr> = {}): StackPr => ({ repo: REPO, number, parent, state: 'open', status: 'ready', ...extra })
const merged = { state: 'merged', status: 'merged' } as const

const seven = [pr(1, null, merged), pr(2, 1), pr(3, 2), pr(4, 3), pr(5, 4), pr(6, 3), pr(7, 6)]

describe('the stack graph', () => {
  it('counts everything that waits on a PR, down a 7-PR tree', () => {
    const graph = stackGraph(seven)
    expect([2, 3, 4, 5, 6, 7].map((number) => graph.blocks(id(number)))).toEqual([5, 4, 1, 0, 1, 0])
    expect(graph.nodes.get(id(3))?.blocks.sort()).toEqual([4, 5, 6, 7].map(id))
    expect(graph.nodes.get(id(5))).toMatchObject({ parent: id(4), depth: 4 })
  })

  it('a merged PR blocks nothing, and neither does a closed one between two open ones', () => {
    expect(stackGraph(seven).blocks(id(1))).toBe(0)
    expect(stackGraph([pr(1, null), pr(2, 1, { state: 'closed', status: 'closed' }), pr(3, 2)]).blocks(id(1))).toBe(0)
  })

  it('names the PRs that do not depend on each other', () => {
    const graph = stackGraph(seven)
    expect(graph.independent(id(4))).toEqual([id(6), id(7)])
    expect(graph.independent(id(2))).toEqual([])
    expect(graph.reviewableTogether).toEqual([[id(4), id(6)]])
  })

  it('a 48-PR stack: one line of 24 and 24 side by side', () => {
    const line = Array.from({ length: 24 }, (_, at) => pr(100 + at, at === 0 ? null : 99 + at))
    const fan = Array.from({ length: 24 }, (_, at) => pr(200 + at, 123))
    const graph = stackGraph([...fan, ...line])
    expect(graph.order).toHaveLength(48)
    expect(graph.blocks(id(100))).toBe(47)
    expect(graph.blocks(id(123))).toBe(24)
    expect(graph.blocks(id(200))).toBe(0)
    expect(graph.independent(id(200))).toHaveLength(23)
    expect(graph.ancestors(id(200))).toHaveLength(24)
  })

  it('keeps repos apart and joins a PR that two projects list', () => {
    const graph = stackGraph([pr(1, null), pr(2, 1), pr(2, null), pr(2, 1, { repo: 'anchor-g/other' }), pr(3, 2, { repo: 'anchor-g/other' })])
    expect(graph.nodes.size).toBe(4)
    expect(graph.blocks(id(1))).toBe(1)
    expect(graph.nodes.get(prId('anchor-g/other', 2))?.parent).toBeNull()
  })

  it('survives PRs that point at each other', () => {
    const graph = stackGraph([pr(1, 2), pr(2, 1)])
    expect(graph.blocks(id(1))).toBe(1)
    expect(graph.ancestors(id(1))).toEqual([id(2)])
  })
})
