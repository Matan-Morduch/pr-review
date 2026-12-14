import { describe, expect, it } from 'vitest'
import { spokenAnswer } from './runText'

describe('what a run said, for a person', () => {
  it('drops the data after the words, and the lines for the app', () => {
    expect(spokenAnswer('[step:plan] Two cases\nNothing new.\n\n{"items": [{"id": "I-1"}]}')).toBe('Nothing new.')
  })
  it('never shows raw JSON alone', () => expect(spokenAnswer('{"items": []}')).toMatch(/list for the app/))
  it('keeps plain words', () => expect(spokenAnswer('Read {a} and b')).toBe('Read {a} and b'))
})
