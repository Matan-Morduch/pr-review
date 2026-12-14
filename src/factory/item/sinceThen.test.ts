import { describe, expect, it } from 'vitest'
import { sinceThen } from './sinceThen'

const row = (number: number, mergedAt: string | null) => ({ number, mergedAt })
describe('what changed after a message of the lead', () => {
  const said = '2026-12-11T18:21:00Z'
  it('says which PRs it names were merged later', () => {
    expect(sinceThen('You review **#14727**. It stays a draft until #14727 merges; #14700 is merged.', said, [row(14727, '2026-12-11T18:45:00Z'), row(14700, '2026-12-11T10:00:00Z')])).toBe('Since then #14727 was merged.')
    expect(sinceThen('#1 and #2', said, [row(1, '2026-12-12T00:00:00Z'), row(2, '2026-12-12T00:00:00Z')])).toBe('Since then #1 and #2 were merged.')
  })
  it('is silent when nothing it names moved', () => {
    expect(sinceThen('#1472 is open', said, [row(14727, '2026-12-12T00:00:00Z'), row(1472, null)])).toBe('')
  })
})
