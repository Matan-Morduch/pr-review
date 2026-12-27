import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import type { World } from '../../server/sandbox/world.ts'
import type { SeenPr } from '../hub/autoPreview'
import type { Job } from '../hub/jobs'
import type { PreviewTest } from '../hub/previewTest'
import { newLevels } from './autopilot'
import type { PreReviewFact } from './inboxTypes'

// The seeded sandbox with the real server modules: ssh, Claude, GitHub and Linear are fakes.
const root = path.join(mkdtempSync(path.join(tmpdir(), 'auto-preview-')), 'box')
const PROJECT = 'ANCR-5737'
const NUMBER = 15416
const KEY = `anchor-g/mono#${NUMBER}`
const at = (name: string) => path.join(root, 'data', name)
const json = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8')) as T
const store = () => json<{ tests: Record<string, PreviewTest>; seen: Record<string, SeenPr>; autoSince?: string }>(at('preview-tests.json'))
const jobs = () => json<{ jobs: Job[] }>(at('jobs.json')).jobs.filter((job) => job.kind === 'preview-test')
const changePr = (change: Partial<World['prs'][number]>) => {
  const world = json<World>(path.join(root, 'world.json'))
  Object.assign(world.prs.find((pr) => pr.number === NUMBER) as object, change)
  writeFileSync(path.join(root, 'world.json'), JSON.stringify(world))
}
let gate: PreReviewFact = { checks: 'green', review: 'passed' }
let auto: typeof import('../../server/autopilotRun.ts')
let previews: typeof import('../../server/autoPreview.ts')
let hub: typeof import('../../server/hub.ts')
const fact = async () => {
  const found = await hub.loadHub(false)
  return (await previews.previewFacts(found.projects, found.viewer))[`pr:${KEY}`]
}
const pass = async () => {
  await hub.loadHub(true)
  await auto.passNow(PROJECT)
}
const setLevel = (level: 'self' | 'never') => {
  const autopilot = json<{ projects: Record<string, unknown> }>(at('autopilot.json'))
  writeFileSync(at('autopilot.json'), JSON.stringify({ ...autopilot, projects: { ...autopilot.projects, [PROJECT]: { levels: { ...newLevels(), prepare: 'never', 'preview-test': level }, since: null } } }))
}
const setPaused = (paused: string | null) => writeFileSync(at('autopilot.json'), JSON.stringify({ ...json<object>(at('autopilot.json')), paused }))

beforeAll(async () => {
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  const world = json<World>(path.join(root, 'world.json'))
  const viewer = world.prs.find((pr) => pr.author === undefined)
  world.prs = world.prs.filter((pr) => pr.number !== NUMBER)
  world.prs.push({ ...viewer, repo: 'anchor-g/mono', number: NUMBER, title: `F1 pending contacts [${PROJECT}]`, state: 'OPEN', draft: true, base: 'master', head: 'f1-pending', sha: 'a'.repeat(40), checks: 'SUCCESS', files: [{ path: 'packages/frontend/src/a.tsx', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }], comments: [{ id: 1, author: 'github-actions[bot]', body: `https://pr-${NUMBER}.preview.anchor-hq.io\n<!-- fe-preview-comment -->`, at: new Date().toISOString() }] } as World['prs'][number])
  const ticket = world.tickets.find((candidate) => candidate.id === PROJECT)
  if (ticket) ticket.prs = [...(ticket.prs ?? []), KEY]
  writeFileSync(path.join(root, 'world.json'), JSON.stringify(world))
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
  auto = await import('../../server/autopilotRun.ts')
  previews = await import('../../server/autoPreview.ts')
  hub = await import('../../server/hub.ts')
  previews.previewsAfter(async (projects) => Object.fromEntries(projects.flatMap((project) => project.prs.map((pr) => [`pr:${pr.repo}#${pr.number}`.toLowerCase(), gate]))))
  const { setSwitch } = await import('../../server/automation.ts')
  await setSwitch(PROJECT, true)
  setLevel('self')
}, 60_000)

it('leaves the PR that was ready before, tests its next commit once Claude checked it, and once only', async () => {
  await pass()
  expect(store().seen[KEY]).toMatchObject({ old: true })
  expect(jobs()).toEqual([])
  expect(await fact()).toBeUndefined()

  changePr({ sha: 'b'.repeat(40), updatedAt: new Date().toISOString() })
  gate = { checks: 'running', review: 'running' }
  await pass()
  expect(store().seen[KEY]).toMatchObject({ offered: 'yes', settledAt: null })
  expect(jobs()).toEqual([])
  expect(await fact()).toMatchObject({ state: 'running' })

  gate = { checks: 'green', review: 'passed' }
  setLevel('never')
  await pass()
  expect(jobs()).toEqual([])
  expect(await fact()).toBeUndefined()

  setLevel('self')
  setPaused(new Date().toISOString())
  await pass()
  expect(jobs()).toEqual([])
  expect(await fact()).toBeUndefined()

  setPaused(null)
  await pass()
  expect(store().tests[KEY]).toMatchObject({ auto: true, phase: 'testing', testedSha: 'b'.repeat(40) })
  expect(jobs()).toEqual([expect.objectContaining({ by: 'app', action: 'preview-test' })])
  await pass()
  expect(jobs()).toHaveLength(1)
}, 60_000)
