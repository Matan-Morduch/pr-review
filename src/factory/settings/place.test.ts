import { expect, it } from 'vitest'
import { routeOf } from '../shell/routes'
import { placeOfSection, SHOWN_PAGES } from './place'

const at = (section: string) => {
  const { page, part } = placeOfSection(section)
  return [page.name, part]
}

it('has five pages', () => expect(SHOWN_PAGES.map((page) => page.name)).toEqual(['Autopilot', 'Connections', 'Review', 'Display and keys', 'How to use']))

it('opens the right page for every old link', () => {
  expect(at('general')).toEqual(['Autopilot', null])
  expect(at('review')).toEqual(['Review', null])
  expect(at('integrations')).toEqual(['Connections', null])
  expect(at('machines')).toEqual(['Connections', 'machines'])
  expect(at('device')).toEqual(['Display and keys', null])
  expect(at('keyboard')).toEqual(['Display and keys', 'keyboard'])
  expect(at('how-to-use')).toEqual(['How to use', null])
  expect(at('something-else')).toEqual(['Autopilot', null])
  expect(routeOf('?at=settings&section=projects')).toEqual({ at: 'work', view: 'items' })
  expect(routeOf('?at=settings&section=inbox')).toEqual({ at: 'work', view: 'items' })
  expect(routeOf('?at=settings&section=deploy')).toEqual({ at: 'deploy', setup: true })
})

it('a link follows a part that moved to another page', () => {
  const pages = (first: string[], second: string[]) => [first, second].map((ids, position) => ({ id: `page-${position}`, name: '', parts: ids }))
  expect(placeOfSection('b', pages(['a', 'b'], ['c'])).page.id).toBe('page-0')
  expect(placeOfSection('b', pages(['a'], ['c', 'b']))).toMatchObject({ page: { id: 'page-1' }, part: 'b' })
})

it('gives every page and part a name of its own', () => {
  const ids = SHOWN_PAGES.flatMap((page) => [page.id, ...page.parts])
  expect(new Set(ids).size).toBe(ids.length)
})
