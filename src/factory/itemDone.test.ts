import { describe, expect, it } from 'vitest'
import type { ItemGroup } from './itemTypes'
import { afterDone, doneItemIds, doneTickets, idsOfArchivedProjects, isItemDone } from './itemDone'

const item = (id: string, group: ItemGroup, over: { aliases?: string[]; ticket?: string | null } = {}) => ({ id, group, aliases: over.aliases ?? [], ticket: over.ticket === undefined ? null : over.ticket })

describe('an item that is done', () => {
  it('is closed, archived or finished; active and waiting ones are not', () => {
    expect((['archived', 'finished', 'active', 'waiting'] as const).map((group) => isItemDone({ group }))).toEqual([true, true, false, false])
  })

  it('is known by its id and by every alias it was reached by', () => {
    const items = [item('bug:ANCR-9078', 'archived', { aliases: ['feature:ANCR-9078', 'work:w-c11e3cb14d8c'] }), item('feature:ANCR-5', 'active', { aliases: ['work:w-1'] })]
    expect([...doneItemIds(items)]).toEqual(['bug:ANCR-9078', 'feature:ANCR-9078', 'work:w-c11e3cb14d8c'])
  })

  it('an archived project takes its feature and bug with it', () => {
    expect(idsOfArchivedProjects(['ANCR-1'])).toEqual(['feature:ANCR-1', 'bug:ANCR-1'])
  })

  it('gives its ticket, unless another item with that ticket is still open', () => {
    const items = [item('bug:ANCR-9078', 'archived', { ticket: 'ANCR-9078' }), item('feature:ANCR-7', 'finished', { ticket: 'ANCR-7' }), item('bug:ANCR-7', 'active', { ticket: 'ANCR-7' }), item('task:t1', 'archived')]
    expect([...doneTickets(items)]).toEqual(['ANCR-9078'])
  })

  it('leaves no asks behind; a report you can still read stays, quiet; "Reopened" and the question about reopening stay as they are', () => {
    const left = afterDone(new Set(['bug:ANCR-9078', 'feature:ANCR-9078', 'bug:ANCR-9687']))
    expect(left({ item: 'feature:ANCR-9078', rule: 'wait-over', bucket: 'blocked' })).toEqual([])
    expect(left({ item: 'bug:ANCR-9687', rule: 'proposal', bucket: 'blocked' })).toEqual([])
    expect(left({ item: 'feature:ANCR-9078', rule: 'question', bucket: 'blocked' })).toEqual([])
    expect(left({ item: 'bug:ANCR-9687', rule: 'report', bucket: 'blocked' })).toEqual([{ item: 'bug:ANCR-9687', rule: 'report', bucket: 'new' }])
    expect(left({ item: 'feature:ANCR-9078', rule: 'reopened', bucket: 'blocked' })).toEqual([{ item: 'feature:ANCR-9078', rule: 'reopened', bucket: 'blocked' }])
    expect(left({ item: 'feature:ANCR-9078', rule: 'reopen-ask', bucket: 'blocked' })).toEqual([{ item: 'feature:ANCR-9078', rule: 'reopen-ask', bucket: 'blocked' }])
    expect(left({ item: 'feature:ANCR-5', rule: 'wait-over', bucket: 'blocked' })).toEqual([{ item: 'feature:ANCR-5', rule: 'wait-over', bucket: 'blocked' }])
  })
})
