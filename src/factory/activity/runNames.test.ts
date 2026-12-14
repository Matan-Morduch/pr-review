import { describe, expect, it } from 'vitest'
import { placesOf, placeText } from '../projectOf'
import { aboutJob, placeOfEvent, placeOfRunRow } from './runNames'

const prs = [{ repo: 'a/b', number: 14041, title: 'Round late fees [ANCR-9]', tickets: ['ANCR-9'] }]
const places = placesOf([{ ticket: 'ANCR-1', title: 'Bulk create', tickets: [{ id: 'ANCR-1', title: 'Bulk create' }, { id: 'ANCR-9', title: 'Late fee rounding' }], prs }])
const says = (subject: string, input: Record<string, string> = {}) => {
  const about = aboutJob({ subject, input }, prs, places)
  return [about.on, placeText(placeOfRunRow({ ...about, ticket: 'ANCR-1' }, places))]
}

describe('what a run is about, in names', () => {
  it('a project, a bug and a PR', () => {
    expect(says('ANCR-1')).toEqual(['Bulk create', 'Bulk create (ANCR-1)'])
    expect(says('ANCR-9', { bug: 'ANCR-9' })).toEqual(['Late fee rounding', 'Bulk create (ANCR-1) › Late fee rounding (ANCR-9)'])
    expect(says('#14041', { bugs: 'ANCR-9', pr: '14041' })).toEqual(['#14041 Round late fees', 'Bulk create (ANCR-1) › Late fee rounding (ANCR-9)'])
    expect(says('#14041', { bugs: 'ANCR-9, ANCR-8' })[1]).toBe('Bulk create (ANCR-1) › Late fee rounding (ANCR-9)')
  })
  it('a request by its title, and what nobody knows by its id', () => {
    expect(says('I-1', { title: 'Show the reason' })).toEqual(['Show the reason', 'Bulk create (ANCR-1)'])
    expect(says('ANCR-77', { bug: 'ANCR-77' })).toEqual(['ANCR-77', 'Bulk create (ANCR-1) › ANCR-77'])
    expect(says('#5')).toEqual(['#5', 'Bulk create (ANCR-1)'])
  })
  it('a run of no project says no place', () => expect(placeOfRunRow({ about: null, pr: null, ticket: '' }, places)).toEqual({ project: null, sub: null }))
})

describe('where a log line belongs', () => {
  const moved = (ticket: string, project?: string) => placeText(placeOfEvent({ ticket, data: project ? { project } : {} }, places))
  it('a sub-ticket no project lists sits under the project the event names', () => expect(moved('ANCR-77', 'ANCR-1')).toBe('Bulk create (ANCR-1) › ANCR-77'))
  it('a listed sub-ticket keeps its place', () => expect(moved('ANCR-9')).toBe('Bulk create (ANCR-1) › Late fee rounding (ANCR-9)'))
  it('a bug without a feature is not put under a project called standalone', () => expect(moved('ANCR-77', 'standalone')).toBe('ANCR-77'))
})
