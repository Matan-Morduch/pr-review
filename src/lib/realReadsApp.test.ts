import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { readOnlyFetch, sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import { realReads } from '../../server/sandbox/realReads.ts'
import type { World } from '../../server/sandbox/world.ts'

// The app's own write functions against a made-up GitHub and Linear that stand for the real ones: only reads may reach them.
const root = mkdtempSync(path.join(tmpdir(), 'reads-app-'))
const dataDir = path.join(root, 'data')
const REPO = 'anchor-g/mono'
const ref = { owner: 'anchor-g', repo: 'mono', number: 7 }
const sha = '7'.repeat(40)
const world: World = {
  viewer: 'alex',
  viewerName: 'Alex Reviewer',
  people: [],
  tickets: [{ id: 'SHOP-1', title: 'Checkout', state: 'In Progress', prs: [`${REPO}#7`] }],
  prs: [{ repo: REPO, number: 7, title: 'Change [SHOP-1]', state: 'OPEN', base: 'master', head: 'b7', sha, checks: 'SUCCESS', mergeState: 'CLEAN' }],
}
const reached: { method: string; url: string; body: string }[] = []
const outside = path.join(root, 'outside')
const told = () => readFileSync(path.join(root, 'outward.jsonl'), 'utf8')

beforeAll(() => {
  mkdirSync(dataDir, { recursive: true })
  mkdirSync(outside)
  writeFileSync(path.join(outside, 'world.json'), JSON.stringify(world))
  writeFileSync(path.join(outside, 'outward.jsonl'), '')
  writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ linearApiKey: 'made-up' }))
  writeFileSync(path.join(dataDir, 'projects.json'), JSON.stringify({ projects: [{ ticket: 'SHOP-1', addedAt: '2026-12-01T00:00:00Z' }] }))
  writeFileSync(path.join(dataDir, 'anchor-g__mono__7.review.json'), JSON.stringify({ approval: { sha } }))
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  const answer = sandboxFetch(outside)
  const network: typeof fetch = (input, init) => {
    reached.push({ method: init?.method ?? 'GET', url: String(input), body: String(init?.body ?? '') })
    return answer(input, init)
  }
  vi.stubGlobal('fetch', readOnlyFetch(root, realReads({ network, tokens: { github: 'g', linear: 'l' }, cacheDir: path.join(root, 'reads') })))
})

describe('what the app writes does not leave the preview', () => {
  it('closes, merges, moves and comments only in its own log', async () => {
    const queue = await import('../../server/mergeQueue.ts')
    const hub = await import('../../server/hub.ts')
    await queue.queueMerge(ref)
    await vi.waitFor(() => expect(told()).toContain('/pulls/7/merge'), 5000)
    await queue.closePr(ref)
    expect(await hub.setTicketState('SHOP-1', 'Done')).toContain('Done')
    await hub.postTicketComment('SHOP-1', 'Hello')
    for (const write of ['"method":"PATCH"', 'issueUpdate', 'commentCreate']) expect(told()).toContain(write)

    const left = JSON.parse(readFileSync(path.join(outside, 'world.json'), 'utf8')) as World
    expect(left).toEqual(world)
    expect(reached.length).toBeGreaterThan(3)
    for (const call of reached) {
      expect(['GET', 'POST']).toContain(call.method)
      expect(call.body).not.toContain('mutation')
      if (call.method === 'POST') expect(call.url).toMatch(/\/graphql$/)
    }
  })
})
