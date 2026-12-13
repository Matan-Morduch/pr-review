import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'

it('reads nothing by itself while everything is paused', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'paused-'))
  vi.stubEnv('PR_REVIEW_DATA_DIR', root)
  const { changeAutopilot, unlessPaused } = await import('../../server/autopilot.ts')
  let runs = 0
  const tick = unlessPaused(() => (runs += 1))
  await changeAutopilot((store) => ({ ...store, paused: '2026-12-13T10:00:00Z' }))
  await tick()
  expect(runs).toBe(0)

  // Due today, and looked at only when nothing is paused: the day is marked as done by the check itself.
  writeFileSync(path.join(root, 'work-check.json'), JSON.stringify({ lastDay: '2026-01-01' }))
  const { runTimerOnce } = await import('../../server/timers.ts')
  const { readJson } = await import('../../server/store.ts')
  await import('../../server/work.ts')
  vi.useFakeTimers({ now: new Date('2026-12-13T12:00:00Z'), toFake: ['Date'] })
  const lastDay = async () => ((await readJson(path.join(root, 'work-check.json'))) as { lastDay: string }).lastDay
  await runTimerOnce('spec-check')
  expect(await lastDay()).toBe('2026-01-01')
  await changeAutopilot((store) => ({ ...store, paused: null }))
  await runTimerOnce('spec-check')
  expect(await lastDay()).toBe('2026-12-13')
  await tick()
  expect(runs).toBe(1)
  vi.useRealTimers()
})
