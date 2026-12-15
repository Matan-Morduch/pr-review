import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, expect, it, vi } from 'vitest'
import { sandboxEnv, sandboxFetch } from '../../server/sandbox/prepare.ts'
import type { World } from '../../server/sandbox/world.ts'

const root = path.join(mkdtempSync(path.join(tmpdir(), 'reopen-')), 'box')
const file = (name: string) => path.join(root, 'data', name)

// Seeding runs git about 25 times, which takes many seconds on a busy machine.
beforeAll(() => {
  execFileSync(process.execPath, ['sandbox/seed.mjs', root], { stdio: 'ignore' })
  vi.stubEnv('PR_REVIEW_DATA_DIR', path.join(root, 'data'))
  vi.stubEnv('PR_REVIEW_SANDBOX', root)
  for (const [name, value] of Object.entries(sandboxEnv({ LANG: 'C' }, root, path.resolve('sandbox/bin'), path.dirname(process.execPath)))) vi.stubEnv(name, value)
  vi.stubGlobal('fetch', sandboxFetch(root))
}, 60_000)

it('a feature that could not be brought back is tried again', { timeout: 60_000 }, async () => {
  const world = JSON.parse(readFileSync(path.join(root, 'world.json'), 'utf8')) as World
  const base = world.tickets.find((ticket) => ticket.id === 'ANCR-9112') ?? world.tickets[0]
  writeFileSync(path.join(root, 'world.json'), JSON.stringify({ ...world, tickets: [...world.tickets, { ...base, id: 'ANCR-9999', title: 'It broke again', parent: 'ANCR-7001', state: 'Triage', labels: ['Bug'], createdAt: new Date().toISOString() }] }))
  const { lookForReopened } = await import('../../server/reopen.ts')
  const { readReopened } = await import('../../server/reopenStore.ts')
  // A folder in the place of the temporary file: the marks cannot be written, as on a full disk.
  mkdirSync(file('items.json.tmp'))
  await lookForReopened().catch(() => undefined)
  expect((await readReopened()).entries).toEqual([])
  rmSync(file('items.json.tmp'), { recursive: true })
  await lookForReopened()
  expect((await readReopened()).entries.map((entry) => entry.by)).toContain('ANCR-9999')
  const { events } = await import('../../server/events.ts')
  await vi.waitFor(async () => expect((await events.all()).filter((event) => event.type === 'item.reopened')).toHaveLength(1))
})
