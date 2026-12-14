import { describe, expect, it } from 'vitest'
import { matchingChoices } from '../ui/choices'
import { countText, headerText, NO_PROJECT, projectChoices, titleInPlace } from './projectFilter'

const row = (id: string | null, name = '') => ({ project: id, place: { project: id ? { id, name } : null, sub: null } })
const times = (count: number, make: () => ReturnType<typeof row>) => Array.from({ length: count }, make)

describe('the projects of the filter', () => {
  it('most blocked first, then most new, rows of no project last', () => {
    const blocked = [...times(2, () => row('ANCR-1', 'Returns')), ...times(5, () => row(null)), ...times(3, () => row('ANCR-2', 'Late fees'))]
    const fresh = [row('ANCR-3', 'Export'), ...times(4, () => row('ANCR-4', 'Notes')), row('ANCR-1', 'Returns')]
    const choices = projectChoices(blocked, fresh)
    expect(choices.map((choice) => [choice.name, countText(choice)])).toEqual([['Late fees', '3 blocked'], ['Returns', '2 blocked · 1 new'], ['Notes', '4 new'], ['Export', '1 new'], ['No project', '5 blocked']])
    expect(choices.at(-1)?.value).toBe(NO_PROJECT)
    expect(choices.reduce((sum, choice) => sum + choice.blocked + choice.fresh, 0)).toBe(blocked.length + fresh.length)
  })

  it('offers no "No project" when every row has one', () => expect(projectChoices([row('ANCR-1')], []).map((choice) => choice.value)).toEqual(['ANCR-1']))
})

it('finds a project by words of its name or by its id', () => {
  const choices = [
    { value: 'a', id: 'ANCR-8052', name: 'Bulk create: pricing' },
    { value: 'b', id: 'ANCR-5737', name: 'Return an ad-hoc invoice' },
    { value: 'c', id: 'ANCR-7523', name: 'Invoice emails' },
  ]
  const names = (typed: string) => matchingChoices(choices, typed).map((choice) => choice.value)
  expect(names('')).toEqual(['a', 'b', 'c'])
  expect(names('invoice')).toEqual(['b', 'c'])
  expect(names('hoc RETURN')).toEqual(['b'])
  expect(names('52')).toEqual(['a', 'c'])
  expect(names('ancr-5737')).toEqual(['b'])
  expect(names('voice')).toEqual(['b', 'c'])
  expect(names('ad bulk')).toEqual([])
  expect(matchingChoices([{ value: 'x', id: 'ANCR-1', name: 'Templates: bulk changes' }, { value: 'y', id: 'ANCR-2', name: 'Late fees: bulk changes' }], 'bulk late').map((choice) => choice.value)).toEqual(['y', 'x'])
  expect(names('zzz')).toEqual([])
})

it('a filtered header says it counts a part', () => {
  expect(headerText({ blocked: 3, fresh: 1 }, { blocked: 12, fresh: 30 }, true)).toBe('3 of 12 blocked on you · 1 of 30 new')
  expect(headerText({ blocked: 12, fresh: 30 }, { blocked: 12, fresh: 30 }, false)).toBe('12 blocked on you · 30 new')
})

it('a title does not repeat the project beside it, and still names a sub-ticket', () => {
  const project = { id: 'ANCR-1', name: 'Returns' }
  expect(titleInPlace('Claude answered · Returns', { project, sub: null })).toBe('Claude answered')
  expect(titleInPlace('Your go · Returns · blocks the build', { project, sub: null })).toBe('Your go · blocks the build')
  expect(titleInPlace('Claude answered · Returns and more', { project, sub: null })).toBe('Claude answered · Returns and more')
  expect(titleInPlace('Claude answered · Returns', { project, sub: { id: 'ANCR-2', name: 'Returns' } })).toBe('Claude answered · Returns')
  expect(titleInPlace('Ready to review · #10', { project, sub: null })).toBe('Ready to review · #10')
})
