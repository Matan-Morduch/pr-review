import { expect, it } from 'vitest'
import { GONE, isGone } from './goneFile'

it('tells a deleted file from a failed reading', () => {
  expect(isGone(new Error(GONE))).toBe(true)
  expect(isGone(new Error('GitHub did not answer'))).toBe(false)
  expect(isGone('x')).toBe(false)
})
