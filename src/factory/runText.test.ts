import { describe, expect, it } from 'vitest'
import { readable, sayingNow, spokenAnswer } from './runText'

describe('what a run said, for a person', () => {
  it('drops the data after the words, and the lines for the app', () => {
    expect(spokenAnswer('[step:plan] Two cases\nNothing new.\n\n{"items": [{"id": "I-1"}]}')).toBe('Nothing new.')
  })
  it('never shows raw JSON alone', () => expect(spokenAnswer('{"items": []}')).toMatch(/list for the app/))
  it('keeps the words of the marks when there is nothing else', () => {
    expect(readable('[step:s1] 41 uses\n[step:s2] all pass')).toBe('- 41 uses\n- all pass')
    expect(readable('[step:s1] 41 uses')).toBe('41 uses')
    expect(readable('[step:s1] 41 uses\nAll done.')).toBe('All done.')
  })
  it('keeps plain words', () => expect(spokenAnswer('Read {a} and b')).toBe('Read {a} and b'))
})

describe('what Claude says while it works', () => {
  const said = (...texts: string[]) => sayingNow(texts.map((text) => ({ t: 'text', text })))
  it('leaves out the data at the end of an answer', () => expect(said('Planned.\n{"plan": [{"title": "a"}]}')).toBe('Planned.'))
  it('leaves it out of a code block too, on one line or many', () => {
    expect(said('Planned.\n```json\n{"plan": []}\n```')).toBe('Planned.')
    expect(said('Planned.\n```json\n{\n  "plan": []\n}\n```')).toBe('Planned.')
  })
  it('shows what was said before when the last text is only data', () => expect(said('The tests pass.', '{"status": "done"}')).toBe('The tests pass.'))
  it('says nothing when there is only data', () => expect(said('{"status": "done"}')).toBe(''))
  it('reads only texts, and shows the end of a long one', () => {
    expect(sayingNow([{ t: 'text', text: 'Looking.' }, { t: 'tool', text: 'Read a.ts' }])).toBe('Looking.')
    expect(said('x'.repeat(5000))).toHaveLength(1200)
  })
})
