import { describe, expect, it } from 'vitest'
import { saidAfter } from './rowSaid'

describe('saidAfter', () => {
  it("uses the server's own words when it has them", () => {
    expect(saidAfter('Not now', { text: 'Comes back tomorrow', cards: [] })).toBe('Comes back tomorrow')
    expect(saidAfter('Create 2 tickets', { text: 'It was answered already' })).toBe('It was answered already')
  })
  it('never says done for work that only started', () => {
    expect(saidAfter('Investigate', { ok: true })).toBe('Investigation started.')
    expect(saidAfter('Try again', { ok: true })).toBe('Started again.')
    expect(saidAfter('Fix again (try 2 of 3)', null)).toBe('Started again.')
    expect(saidAfter('Write answers', undefined)).toBe('Claude writes the answers.')
  })
  it('says what happened for the small ones', () => {
    expect(saidAfter('Seen', { ok: true })).toBe('Marked as seen.')
    expect(saidAfter('Stop merging', {})).toBe('Out of the merge queue.')
    expect(saidAfter('Check again', {})).toBe('Read again.')
  })
  it('falls back to the label', () => {
    expect(saidAfter('Something new', { text: '' })).toBe('Something new: done.')
  })
})
