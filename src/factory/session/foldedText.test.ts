import { expect, it } from 'vitest'
import { foldedText } from './foldedText'

it('folds only a long text, between two paragraphs, and closes an open code block', () => {
  expect(foldedText('Short')).toEqual({ shown: 'Short', isFolded: false })
  const long = `First\n\n\`\`\`\n${'a'.repeat(700)}\n\n${'b'.repeat(900)}\n\`\`\``
  const { shown, isFolded } = foldedText(long)
  expect(isFolded).toBe(true)
  expect(shown.endsWith('\n```')).toBe(true)
  expect(shown).not.toContain('bbb')
})
