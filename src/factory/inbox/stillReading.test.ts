import { expect, it } from 'vitest'
import { countOf, queueToShow, stillReading } from './stillReading'

it('says that the list is a part while something is read for the first time', () => {
  expect(stillReading([])).toBeNull()
  expect(stillReading(['the projects', 'GitHub'])).toContain('Still reading the projects and GitHub.')
  expect(countOf({ count: 7, loading: ['the projects'] })).toBe('7+')
  expect(countOf({ count: 7, loading: [] })).toBe('7')
  expect(countOf({ count: 0, loading: ['GitHub'] })).toBe('')
})

it('does not call a merge stopped before the projects say whether its PR is still open', () => {
  const entries = [{ state: 'stopped' }, { state: 'queued' }]
  expect(queueToShow(entries, true)).toEqual([{ state: 'queued' }])
  expect(queueToShow(entries, false)).toEqual(entries)
})
