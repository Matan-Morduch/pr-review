import { expect, test } from 'vitest'
import { draftOf, handOverRows, messageFor, withTicket, personName } from './handOver'

const finding = { summary: 'The form drops a leading 0.', example: '' }
const draft = draftOf({ title: 'Save crashes', ticket: null }, finding, 'https://x.slack.com/archives/C1/p1', 'Dana Front')

test('the ticket and the message are both there to read before anything goes out', () => {
  expect(draft.description).toBe('The form drops a leading 0.\n\n**The alert:** https://x.slack.com/archives/C1/p1')
  expect(draft.message).toBe('Hi Dana, the form drops a leading 0. {ticket} has the cause, could you take it?')
})
test('the greeting follows the person, but never your own words', () => {
  expect(messageFor(draft, 'Pat Product')).toMatch(/^Hi Pat, the form/)
  expect(messageFor({ ...draft, message: 'Hey, look at this' }, 'Pat Product')).toBe('Hey, look at this')
})
test('the message always names the ticket', () => {
  expect(withTicket(draft.message, 'AB-1', null)).toContain('AB-1 has the cause')
  expect(withTicket('Hey, look at this', 'AB-1', 'https://l/AB-1')).toBe('Hey, look at this\nAB-1 (https://l/AB-1)')
})
test('a bug with a ticket gets no second one', () => {
  expect(handOverRows(null)).toEqual(['ticket', 'assign', 'dm'])
  expect(handOverRows('AB-1')).toEqual(['assign', 'dm'])
})

test('a person whom Linear knows only by address is still called by name', () => {
  expect(personName('meital@acme.com')).toBe('Meital')
  expect(personName('noa.j@acme.com')).toBe('Noa')
  expect(personName('Dana Front')).toBe('Dana Front')
  expect(draftOf({ title: 'x', ticket: 'AB-1' }, null, null, 'meital@acme.com').message).toMatch(/^Hi Meital, /)
})
