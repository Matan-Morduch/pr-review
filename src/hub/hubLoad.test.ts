import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'

it('asks GitHub and Linear once when several pages and timers want the projects at the same moment', async () => {
  const root = path.join(mkdtempSync(path.join(tmpdir(), 'hub-')), 'box')
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  const fake = sandboxFetch(root)
  let asked = 0
  vi.stubGlobal('fetch', ((input, init) => ((asked += 1), fake(input, init))) as typeof fetch)
  const { loadHub } = await import('../../server/hub.ts')
  await loadHub(true)
  asked = 0
  await loadHub(true)
  const once = asked
  expect(once).toBeGreaterThan(0)

  vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ['Date'] })
  asked = 0
  const answers = await Promise.all([loadHub(false), loadHub(false), loadHub(false)])
  expect(asked).toBe(once)
  expect(new Set(answers).size).toBe(1)

  // "Sync now" must not get an answer that was on its way before the click.
  asked = 0
  await Promise.all([loadHub(true), loadHub(true)])
  expect(asked).toBe(2 * once)
  vi.useRealTimers()
}, 30_000)
