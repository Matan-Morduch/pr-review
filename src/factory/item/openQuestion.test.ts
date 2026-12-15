import { describe, expect, it } from 'vitest'
import { questionHeading, questionNote } from './openQuestion'

const NOW = Date.parse('2026-12-15T12:00:00Z')
const question = { askedBy: 'lead' as const, askedAt: '2026-12-09T14:53:00Z', times: 3, found: 'chat' as const }

describe('the open question card', () => {
  it('says whose lead asked and when', () => {
    expect(questionHeading(question, 'IWA bugs', NOW)).toBe('Open question from the IWA bugs lead · asked 5 days ago')
    expect(questionHeading(question, '', NOW)).toBe('Open question from the lead · asked 5 days ago')
  })

  it('says how often it was asked and where the app found it', () => {
    expect(questionNote(question)).toBe("asked 3 times · found in the lead's chat")
    expect(questionNote({ times: 1, found: 'asked' })).toBe('')
  })
})
