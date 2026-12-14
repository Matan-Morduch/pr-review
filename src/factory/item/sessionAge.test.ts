import { expect, test } from 'vitest'
import { sessionAge } from './sessionAge'

const now = Date.parse('2026-12-14T12:00:00Z')
test('a session says its age, and an old one its first day', () => {
  expect(sessionAge('2026-12-14T11:59:50Z', now)).toBe('just started')
  expect(sessionAge('2026-12-14T09:00:00Z', now)).toBe('3 hours old')
  expect(sessionAge('2026-12-13T10:00:00Z', now)).toBe('1 day old')
  expect(sessionAge('2026-09-13T12:00:00Z', now)).toBe('since Sep 13')
})
