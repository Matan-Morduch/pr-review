import { describe, expect, it } from 'vitest'
import { ticketGroups, ticketTree } from './ticketTree'

const ticket = (id: string, parent: string | null = null) => ({ id, title: `T ${id}`, url: `https://linear.app/x/${id}`, state: 'Backlog', updatedAt: '', parent: parent ? { id: parent, title: `T ${parent}`, url: `https://linear.app/x/${parent}` } : null })
const shape = (nodes: ReturnType<typeof ticketTree>): unknown => nodes.map((node) => [node.id, node.ticket ? 'mine' : 'parent', shape(node.children)])

describe('tickets for you as a tree', () => {
  it('puts a ticket under its parent when the parent is yours too', () => {
    expect(shape(ticketTree([ticket('A-2', 'A-1'), ticket('A-1'), ticket('A-3', 'A-2')]))).toEqual([['A-1', 'mine', [['A-2', 'mine', [['A-3', 'mine', []]]]]]])
  })

  it('groups siblings under a parent that is not yours, shown without a Start', () => {
    expect(shape(ticketTree([ticket('B-2', 'B-1'), ticket('C-1'), ticket('B-3', 'B-1')]))).toEqual([
      ['B-1', 'parent', [['B-2', 'mine', []], ['B-3', 'mine', []]]],
      ['C-1', 'mine', []],
    ])
  })

  it('tickets without a parent stay at the top level in their order', () => {
    expect(shape(ticketTree([ticket('X-1'), ticket('Y-1')]))).toEqual([['X-1', 'mine', []], ['Y-1', 'mine', []]])
  })
})

it('a list of tickets is grouped by the parent, and the ones without one come last', () => {
  const groups = ticketGroups([ticket('C-1'), ticket('B-2', 'B-1'), ticket('A-1'), ticket('A-2', 'A-1'), ticket('A-3', 'A-2')])
  expect(groups.map((group) => [group.parent?.id ?? null, group.tickets.map((entry) => entry.id)])).toEqual([
    ['B-1', ['B-2']],
    ['A-1', ['A-1', 'A-2', 'A-3']],
    [null, ['C-1']],
  ])
})
