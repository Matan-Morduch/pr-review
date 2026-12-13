import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import type { World } from '../../server/sandbox/world.ts'
import { emptyWork } from '../work/work'
import type { Rollout } from './automation'

const root = mkdtempSync(path.join(tmpdir(), 'merge-watch-'))
const dataDir = path.join(root, 'data')
const REPO = 'anchor-g/mono'
const pr = (number: number, ticket: string): World['prs'][number] => ({ repo: REPO, number, title: `Change [${ticket}]`, state: 'OPEN', base: 'master', head: `b${number}`, sha: String(number).repeat(40).slice(0, 40), checks: 'SUCCESS', mergeState: 'CLEAN' })
const world: World = {
  viewer: 'alex',
  viewerName: 'Alex Reviewer',
  people: [],
  tickets: [
    { id: 'SHOP-1', title: 'Checkout', state: 'In Progress', prs: [`${REPO}#8`] },
    { id: 'SHOP-2', title: 'Totals are wrong', state: 'In Progress', parent: 'SHOP-1', labels: ['Bug'], prs: [`${REPO}#7`] },
  ],
  prs: [pr(7, 'SHOP-2'), pr(8, 'SHOP-1'), pr(9, 'SHOP-50')],
}
const data = (name: string, value: unknown) => writeFileSync(path.join(dataDir, name), JSON.stringify(value))
const rollouts = (): Rollout[] => {
  try {
    return (JSON.parse(readFileSync(path.join(dataDir, 'automation.json'), 'utf8')) as { rollouts: Rollout[] }).rollouts
  } catch {
    return []
  }
}

let queue: typeof import('../../server/mergeQueue.ts')
let automation: typeof import('../../server/automation.ts')

const mergeOf = async (number: number) => {
  data(`anchor-g__mono__${number}.review.json`, { approval: { sha: pr(number, '').sha } })
  await queue.queueMerge({ owner: 'anchor-g', repo: 'mono', number })
  await vi.waitFor(async () => expect((await queue.listMergeQueue()).entries.find((entry) => entry.number === number)?.state).toBe('merged'), 5000)
}

beforeAll(async () => {
  mkdirSync(path.join(dataDir, 'work'), { recursive: true })
  writeFileSync(path.join(root, 'world.json'), JSON.stringify(world))
  writeFileSync(path.join(root, 'outward.jsonl'), '')
  data('config.json', { linearApiKey: 'made-up' })
  data('projects.json', { projects: [{ ticket: 'SHOP-1', addedAt: '2026-12-01T00:00:00Z' }] })
  data('work/w-abc123.json', { ...emptyWork('w-abc123', 'alert', 'dev-vm', '2026-12-01T00:00:00Z'), ticket: 'SHOP-50', fix: { pr: `https://github.com/${REPO}/pull/9`, summary: '' } })
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
  queue = await import('../../server/mergeQueue.ts')
  automation = await import('../../server/automation.ts')
  await import('../../server/fixProgress.ts')
})

describe('a merge made by the merge queue', () => {
  it('is watched on its way to demo right away, and the later Linear poll does not watch it again', async () => {
    await mergeOf(7)
    await vi.waitFor(() => expect(rollouts()).toHaveLength(1), 5000)
    const [rollout] = rollouts()
    expect(rollout).toMatchObject({ id: `${REPO}#7`, ticket: 'SHOP-1', bugTickets: ['SHOP-2'], state: 'waiting' })
    expect(rollout.mergeSha).toMatch(/merged00$/)
    await automation.pollProject('SHOP-1')
    await automation.trackQueueMerge(REPO, 7, null, null)
    expect(rollouts()).toHaveLength(1)
  })

  it('watches the fix of an investigation that belongs to no followed project', async () => {
    await mergeOf(9)
    await vi.waitFor(() => expect(rollouts().map((rollout) => [rollout.number, rollout.ticket, rollout.bugTickets])).toContainEqual([9, 'SHOP-50', ['SHOP-50']]), 5000)
  })

  it('is not watched when the PR is no bug fix', async () => {
    await mergeOf(8)
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(rollouts().map((rollout) => rollout.number)).not.toContain(8)
  })
})

describe('a hold', () => {
  it('remembers when it ended, and forgets that when it is set again', async () => {
    await automation.saveHold('SHOP-1', { bug: 'SHOP-2', note: 'the frontend part' })
    expect((await automation.automationState('SHOP-1')).holdsEnded).toEqual({})
    await automation.saveHold('SHOP-1', { bug: 'SHOP-2', note: null })
    expect((await automation.automationState('SHOP-1')).holdsEnded['SHOP-2']).toMatch(/^20/)
    await automation.saveHold('SHOP-1', { bug: 'SHOP-2', note: 'again' })
    expect((await automation.automationState('SHOP-1')).holdsEnded).toEqual({})
  })
})
