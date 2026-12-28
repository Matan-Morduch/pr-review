import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'

// The seeded sandbox with the real server modules; GitHub is a fake.
const root = path.join(mkdtempSync(path.join(tmpdir(), 'pinned-')), 'box')
const pin = (...numbers: number[]) => writeFileSync(path.join(root, 'data', 'favorites.json'), JSON.stringify({ items: numbers.map((number) => ({ kind: 'pr', ref: `anchor-g/mono#${number}` })) }))
let answers = true
let load: typeof import('../../server/pinnedPrs.ts').loadPinnedPrs
let clock = Date.now()

beforeAll(async () => {
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  const fake = sandboxFetch(root)
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
    if (!answers && String(args[0]).includes('api.github.com')) throw new Error('offline')
    return fake(...args)
  })
  load = (await import('../../server/pinnedPrs.ts')).loadPinnedPrs
}, 60_000)

it('says what GitHub knows of a pinned PR of somebody else, and leaves out one that a project has', { timeout: 30_000 }, async () => {
  pin(14810, 14736)
  expect((await load(clock)).prs).toMatchObject([{ number: 14810, title: 'Vendor export columns [ANCR-9200]', author: 'dana-dev', state: 'open', status: 'ready' }])
})

it('says where your own review of it is', async () => {
  writeFileSync(path.join(root, 'data', 'anchor-g__mono__14810.json'), JSON.stringify({ 'a.ts': ['1'] }))
  expect((await load(clock)).prs).toMatchObject([{ status: 'review' }])
})

it('keeps what it knew when GitHub does not answer, and still names one it never read', async () => {
  answers = false
  pin(14810, 424242)
  clock += 10 * 60_000
  expect((await load(clock)).prs).toMatchObject([{ title: 'Vendor export columns [ANCR-9200]' }, { number: 424242, title: 'PR #424242', headSha: '' }])
})
