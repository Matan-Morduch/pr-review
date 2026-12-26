import { expect, it } from 'vitest'
import { qaText } from './qaRule'

it('says where a fixed bug goes, in one sentence', () => {
  expect(qaText(['Noa', 'Shlomi'])).toBe('Bugs opened by Noa and Shlomi go to Ready for QA. Others go to Done.')
  expect(qaText(['Noa'])).toBe('Bugs opened by Noa go to Ready for QA. Others go to Done.')
  expect(qaText(['Noa', 'Shlomi', 'Guy'])).toBe('Bugs opened by Noa, Shlomi and Guy go to Ready for QA. Others go to Done.')
  expect(qaText([])).toBe('Every fixed bug goes to Done.')
})
