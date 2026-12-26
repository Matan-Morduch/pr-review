import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import type { World } from '../../server/sandbox/world.ts'
import { emptyWork, type Slice, type WorkItem } from './work'

const root = mkdtempSync(path.join(tmpdir(), 'herdr-build-'))
const dataDir = path.join(root, 'data')
const REPO = 'anchor-g/mono'
const AT = '2026-12-05T10:00:00.000Z'
const pr = (number: number, head: string): World['prs'][number] => ({ repo: REPO, number, title: `Change [SHOP-1]`, state: 'OPEN', base: 'master', head, sha: String(number).repeat(40).slice(0, 40), draft: true })
const world = (prs: World['prs']): World => ({ viewer: 'alex', viewerName: 'Alex Reviewer', people: [], tickets: [{ id: 'SHOP-1', title: 'Checkout', state: 'In Progress' }], prs })
const slice = (id: string): Slice => ({ id, title: id, lane: 'go', dependsOn: [], tasks: 1, summary: '' })
const write = (name: string, value: unknown) => writeFileSync(path.join(root, name), JSON.stringify(value))
const session = (name: string) => ({ name, machine: 'dev-vm', branch: name, at: AT })

const building: WorkItem = { ...emptyWork('w-abc123', 'ticket', 'dev-vm', AT), ticket: 'SHOP-1', stage: 'build', slices: [slice('S1'), slice('S2')], launch: { mode: 'herdr', parallel: 2, started: ['S1', 'S2'], at: AT }, sessions: [session('shop-1-s1'), session('shop-1-s2')] }
const auditing: WorkItem = { ...emptyWork('w-abc456', 'ticket', 'dev-vm', AT), ticket: 'SHOP-1', stage: 'split', slices: [slice('S1')], audits: [{ name: 'readiness', status: 'needs-you', note: '' }] }

let builds: typeof import('../../server/buildReview.ts')
let work: typeof import('../../server/work.ts')

beforeAll(async () => {
  mkdirSync(path.join(dataDir, 'work'), { recursive: true })
  write('outward.jsonl', '')
  write('world.json', world([pr(7, 'shop-1-s1')]))
  write('data/config.json', { linearApiKey: 'made-up' })
  write('data/projects.json', { projects: [] })
  write('data/work/w-abc123.json', building)
  write('data/work/w-abc456.json', auditing)
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
  builds = await import('../../server/buildReview.ts')
  work = await import('../../server/work.ts')
})

describe('a build whose slices run in herdr sessions', () => {
  it('moves to Review by itself once the last session opened its pull request, and only once', async () => {
    expect(await builds.finishHerdrBuilds()).toEqual([])
    expect(await work.loadWork('w-abc123')).toMatchObject({ stage: 'build', buildMarks: { S1: { state: 'done', pr: 7 } } })
    write('world.json', world([pr(7, 'shop-1-s1'), pr(8, 'shop-1-s2')]))
    expect(await builds.finishHerdrBuilds()).toEqual(['w-abc123'])
    expect((await work.loadWork('w-abc123')).stage).toBe('review')
    await work.updateWork('w-abc123', { stage: 'build' })
    expect(await builds.finishHerdrBuilds()).toEqual([])
    expect((await work.loadWork('w-abc123')).stage).toBe('build')
  })
})

describe('the server', () => {
  it('refuses to build while an audit is open, with the reason', async () => {
    await expect(work.runStep('w-abc456', { step: 'launch', mode: 'herdr', parallel: 2 })).rejects.toThrow('A check before building waits for you: readiness. Answer it before the build starts.')
  })
})
