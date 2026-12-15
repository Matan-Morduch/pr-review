import { describe, expect, it } from 'vitest'
import { headFacts } from './headFacts'

const base = { ticketState: null, people: null, source: null, age: null, machine: null, alsoUnder: [] }

describe('the facts under the title of an item', () => {
  it('show the state and who has it, the rest in the tooltip', () => {
    expect(headFacts({ ...base, ticketState: 'In Progress', people: { assignee: 'Matan Morduch', creator: 'guy@sayanchor.com' }, source: 'started outside the app', machine: 'homebox' })).toEqual({ shown: ['In Progress', 'Matan Morduch'], more: ['In Progress in Linear', 'assigned to Matan Morduch', 'reported by guy@sayanchor.com', 'started outside the app', 'on homebox'] })
  })
  it('say nobody has it when Linear has no assignee', () => {
    expect(headFacts({ ...base, people: { assignee: null, creator: null } }).shown).toEqual(['nobody assigned'])
  })
  it('keep the other projects and the age in the tooltip', () => {
    expect(headFacts({ ...base, alsoUnder: ['Billing'], age: '2 days ago' }).more).toEqual(['also in Billing', '2 days ago'])
  })
})
