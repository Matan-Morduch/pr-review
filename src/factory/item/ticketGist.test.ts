import { describe, expect, it } from 'vitest'
import { ticketGist } from './ticketGist'

describe('the gist of a ticket', () => {
  it('is its first paragraph', () => {
    expect(ticketGist('An invoice is attached to a relationship.\n\n**What happens** The page reads the wrong one.')).toEqual({ text: 'An invoice is attached to a relationship.', more: true })
  })
  it('skips headings and empty lines at the top', () => {
    expect(ticketGist('# Bug\n\n\nThe total is wrong.')).toEqual({ text: 'The total is wrong.', more: false })
  })
  it('stops before agent notes', () => {
    expect(ticketGist('+++ Agent notes\n\n- a file')).toEqual({ text: '', more: true })
    expect(ticketGist('>>> Agent notes\n\n- a file')).toEqual({ text: '', more: true })
  })
  it('cuts a long paragraph at a sentence', () => {
    const long = `${'A short sentence here. '.repeat(20)}`.trim()
    const gist = ticketGist(long)
    expect(gist.more).toBe(true)
    expect(gist.text.length).toBeLessThanOrEqual(300)
    expect(gist.text.endsWith('here.')).toBe(true)
  })
  it('is empty for an empty ticket', () => {
    expect(ticketGist('  \n')).toEqual({ text: '', more: false })
  })
})
