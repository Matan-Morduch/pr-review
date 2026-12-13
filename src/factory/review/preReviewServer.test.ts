import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../../server/sandbox/prepare.ts'
import type { World } from '../../../server/sandbox/world.ts'
import type { AppEvent } from '../events'
import type { PreReview } from './preReview'

// The seeded sandbox with the real server modules: ssh, Claude, GitHub and Linear are fakes.
const root = path.join(mkdtempSync(path.join(tmpdir(), 'pre-review-')), 'box')
const file = (name: string) => path.join(root, 'data', name)
const store = () => (JSON.parse(readFileSync(file('pre-review.json'), 'utf8')) as { prs: Record<string, PreReview> }).prs
const started = () =>
  readFileSync(file('events.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as AppEvent)
    .filter((event) => event.type === 'run.started' && String(event.data?.kind).startsWith('pre-review'))
let asked: string[] = []
let timers: typeof import('../../../server/timers.ts')
let hub: typeof import('../../../server/hub.ts')

beforeAll(async () => {
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  const fake = sandboxFetch(root)
  vi.stubGlobal('fetch', ((input, init) => (asked.push(String(init?.body ?? input)), fake(input, init))) as typeof fetch)
  // As on the real app the first time: it never looked before.
  rmSync(file('pre-review.json'))
  await import('../../../server/api.ts')
  timers = await import('../../../server/timers.ts')
  hub = await import('../../../server/hub.ts')
}, 60_000)

it('leaves the PRs alone that were ready before the app did pre-reviews, and reads the next commit', async () => {
  const { setSwitch } = await import('../../../server/automation.ts')
  await setSwitch('ANCR-6668', true)
  await setSwitch('ANCR-8052', true)
  await timers.runTimerOnce('pre-review')
  const before = Object.entries(store())
  expect(before.length).toBeGreaterThan(0)
  expect(before.every(([, entry]) => entry.state === 'skipped')).toBe(true)
  expect(started()).toEqual([])

  // Nobody has a page open and nothing changed, so GitHub is not asked again for every one of them.
  const at = Date.now()
  vi.useFakeTimers({ now: at + 6 * 60_000, toFake: ['Date'] })
  asked = []
  await timers.runTimerOnce('pre-review')
  expect(asked.filter((body) => body.includes('reviewDecision commits(last: 1)'))).toEqual([])

  const [key] = before[0]
  const world = JSON.parse(readFileSync(path.join(root, 'world.json'), 'utf8')) as World
  for (const pr of world.prs) if (`${pr.repo}#${pr.number}`.toLowerCase() === key) Object.assign(pr, { sha: 'f'.repeat(40), checks: 'SUCCESS', updatedAt: new Date().toISOString() })
  writeFileSync(path.join(root, 'world.json'), JSON.stringify(world))
  await hub.loadHub(true)
  vi.setSystemTime(at + 12 * 60_000)
  await timers.runTimerOnce('pre-review')
  expect(started().map((event) => event.data?.key)).toEqual([`pre-review:${key}`])
  vi.useRealTimers()
}, 30_000)
