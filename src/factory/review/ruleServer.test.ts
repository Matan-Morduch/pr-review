import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../../server/sandbox/prepare.ts'
import type { AppEvent } from '../events'
import type { RuleProposal } from './repeatRequests'

const root = path.join(mkdtempSync(path.join(tmpdir(), 'rule-')), 'box')
// Seeding runs git about 25 times, which takes many seconds on a busy machine.
beforeAll(() => {
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
}, 60_000)

it('Make it a rule starts one run, also from two tabs', async () => {
  const rule = { id: 'r1', wish: 'Name it', times: 3, prs: ['anchor-g/mono#13839'], at: '2026-12-13T00:00:00Z', state: 'open', requests: [] } as unknown as RuleProposal
  writeFileSync(path.join(root, 'data', 'rule-proposals.json'), JSON.stringify({ rules: [rule] }))
  await import('../../../server/api.ts')
  const { ruleProposalsRoute } = await import('../../../server/ruleProposals.ts')
  const yes = () => ruleProposalsRoute('POST', new URL('http://x/rule-proposals'), async () => ({ id: 'r1', answer: 'yes' }))
  expect(await Promise.all([yes(), yes()])).toEqual([{ state: 'working' }, { state: 'working' }])
  const { events } = await import('../../../server/events.ts')
  await vi.waitFor(async () => expect((await events.all()).some((event: AppEvent) => event.type === 'run.started')).toBe(true), 10_000)
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect((await events.all()).filter((event: AppEvent) => event.type === 'run.started' && event.data?.kind === 'rule-pr')).toHaveLength(1)
}, 30_000)
