import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'

const file = (root: string, name: string) => path.join(root, 'data', name)
let root: string
let answersNow: () => void
let asked = 0

beforeEach(() => {
  root = path.join(mkdtempSync(path.join(tmpdir(), 'shown-hub-')), 'box')
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.resetModules()
  asked = 0
  answersNow = () => undefined
  const fake = sandboxFetch(root)
  vi.stubGlobal('fetch', (async (input, init) => {
    asked += 1
    await waiting
    return fake(input, init)
  }) as typeof fetch)
})
let waiting: Promise<void> | null = null
const networkHangs = () => {
  waiting = new Promise((resolve) => (answersNow = () => ((waiting = null), resolve())))
}
afterEach(() => {
  answersNow()
  vi.useRealTimers()
})
const later = (ms: number) => vi.useFakeTimers({ now: Date.now() + ms, toFake: ['Date'] })

it('shows the last reading at once while a new one runs, but what decides waits for the new one', { timeout: 30_000 }, async () => {
  const { loadHub, shownHub } = await import('../../server/hub.ts')
  const first = await loadHub(false)
  later(61_000)
  networkHangs()
  expect(await shownHub()).toBe(first)
  const decides = loadHub(false)
  answersNow()
  const second = await decides
  expect(second).not.toBe(first)
  expect(await shownHub()).toBe(second)
})

it('does not show a reading of long ago', { timeout: 30_000 }, async () => {
  const { loadHub, shownHub } = await import('../../server/hub.ts')
  const first = await loadHub(false)
  later(11 * 60_000)
  expect(await shownHub()).not.toBe(first)
})

it('after a restart shows what the app knew before it, unless the list of projects changed', { timeout: 30_000 }, async () => {
  const before = await import('../../server/hub.ts')
  await before.loadHub(false)
  await vi.waitFor(() => expect(existsSync(file(root, 'hub-kept.json'))).toBe(true))

  vi.resetModules()
  networkHangs()
  const after = await import('../../server/hub.ts')
  expect((await after.shownHub()).projects.map((project) => project.ticket)).toContain('ANCR-5737')
  expect(asked).toBeGreaterThan(0)
  const order = (await after.shownHub()).projects.map((project) => project.ticket).reverse()
  await after.orderProjects(order)
  expect((await after.shownHub()).projects.map((project) => project.ticket)).toEqual(order)
  answersNow()
  await after.loadHub(false)

  vi.resetModules()
  const stored = JSON.parse(readFileSync(file(root, 'projects.json'), 'utf8')) as { projects: { ticket: string }[] }
  writeFileSync(file(root, 'projects.json'), JSON.stringify({ projects: stored.projects.slice(1) }))
  const changed = await import('../../server/hub.ts')
  expect((await changed.shownHub()).projects).toHaveLength(stored.projects.length - 1)
})

it('a project taken off the list is gone from the pages at once', { timeout: 30_000 }, async () => {
  const { loadHub, removeProject, shownHub } = await import('../../server/hub.ts')
  await loadHub(false)
  await removeProject('ANCR-5737')
  expect((await shownHub()).projects.map((project) => project.ticket)).not.toContain('ANCR-5737')
})

it('a PR added to a project leaves it again with Undo', { timeout: 30_000 }, async () => {
  const { loadHub } = await import('../../server/hub.ts')
  const { attachPr } = await import('../../server/attachedPrs.ts')
  const of = async (ticket: string) => (await loadHub(true)).projects.find((project) => project.ticket === ticket)?.prs.map((pr) => pr.number) ?? []
  const other = (await of('ANCR-8052'))[0]
  expect(await of('ANCR-5737')).not.toContain(other)
  await attachPr({ pr: `anchor-g/mono#${other}`, ticket: 'ANCR-5737' })
  expect(await of('ANCR-5737')).toContain(other)
  await attachPr({ pr: `anchor-g/mono#${other}`, ticket: null })
  expect(await of('ANCR-5737')).not.toContain(other)
})

it('a slow reading that began before a change does not put the old list back', { timeout: 30_000 }, async () => {
  const { loadHub, removeProject, shownHub } = await import('../../server/hub.ts')
  await loadHub(false)
  later(61_000)
  asked = 0
  networkHangs()
  const release = answersNow
  const slow = loadHub(false)
  await vi.waitFor(() => expect(asked).toBeGreaterThan(0))
  await new Promise((resolve) => setTimeout(resolve, 50))
  waiting = null
  await removeProject('ANCR-5737')
  release()
  await slow
  expect((await shownHub()).projects.map((project) => project.ticket)).not.toContain('ANCR-5737')
})

it('the list of open PRs is the reading of the Inbox, without one the app knows is merged', { timeout: 30_000 }, async () => {
  const { loadHub } = await import('../../server/hub.ts')
  const { loadOpenPrs } = await import('../../server/inbox.ts')
  const { prs } = await loadOpenPrs()
  const world = JSON.parse(readFileSync(path.join(root, 'world.json'), 'utf8')) as { viewer: string; prs: { number: number; state: string; author?: string }[] }
  const open = world.prs.filter((pr) => pr.state === 'OPEN' && (pr.author ?? world.viewer) === world.viewer).map((pr) => pr.number)
  expect(prs.map((pr) => pr.number).sort()).toEqual(open.sort())
  asked = 0
  await loadOpenPrs()
  expect(asked).toBe(0)
  const merged = (await loadHub(false)).projects.flatMap((project) => project.prs).find((pr) => pr.state === 'open')
  if (merged) merged.state = 'merged'
  expect((await loadOpenPrs()).prs.map((pr) => pr.number)).not.toContain(merged?.number)
})
