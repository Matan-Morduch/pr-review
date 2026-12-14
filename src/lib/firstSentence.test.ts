import { describe, expect, it } from 'vitest'
import { firstSentence } from './firstSentence'

describe('the first sentence of what a run wrote', () => {
  it.each([
    ['Matan merged #14797 (ANCR-8488), so the flag is gone. Full CI passed first: 26 checks.', 'Matan merged #14797 (ANCR-8488), so the flag is gone.'],
    ['Changed go/servers/billing.go and v1.2.3 of it. Next.', 'Changed go/servers/billing.go and v1.2.3 of it.'],
    ['It reads other rows, e.g. the paid ones. Next.', 'It reads other rows, e.g. the paid ones.'],
    ['One line\nand another. Done.', 'One line'],
    ['**Fixed** in `a.ts`, see [the PR](https://x.y/z). More', 'Fixed in a.ts, see the PR.'],
    ['## What happened\n\nIt broke.', 'What happened'],
    ['- first point\n- second', 'first point'],
    ['nothing new · 59 requests on the list', 'nothing new · 59 requests on the list'],
    ['Checks failed. · 480 lines', 'Checks failed. · 480 lines'],
    ['a*b and snake_case_name stay', 'a*b and snake_case_name stay'],
    ['', ''],
  ])('%s', (text, first) => expect(firstSentence(text)).toBe(first))
  it('cuts a sentence that never ends at a word', () => {
    const cut = firstSentence('word '.repeat(100))
    expect(cut.length).toBeLessThanOrEqual(201)
    expect(cut.endsWith('word…')).toBe(true)
  })
})
