import { expect, test } from 'vitest'
import { lastRun } from './lastRun'

const NOW = Date.parse('2026-12-14T12:00:00Z')
const job = (over: Partial<Parameters<typeof lastRun>[0][number]>) => ({ kind: 'monitor' as const, subject: 'AB-1', state: 'done' as const, createdAt: '2026-12-13T10:00:00Z', finishedAt: '2026-12-12T12:00:00Z', summary: 'needs you: 3 of 5 fixes are live. The other two wait.', ...over })

test('says when it last ran and what came of it', () => {
  expect(lastRun([job({}), job({ kind: 'devtest', summary: 'other' })], 'monitor', 'AB-1', NOW)).toEqual({ running: false, text: 'last run 2 days ago: needs you: 3 of 5 fixes are live.' })
  expect(lastRun([], 'monitor', 'AB-1', NOW).text).toBe('never run')
})

test('a run that is going is not started twice', () => {
  expect(lastRun([job({}), job({ state: 'running', finishedAt: null })], 'monitor', 'AB-1', NOW)).toEqual({ running: true, text: 'running now' })
  expect(lastRun([job({ subject: 'I-3', state: 'running' })], 'monitor', 'AB-1', NOW).running).toBe(false)
})
