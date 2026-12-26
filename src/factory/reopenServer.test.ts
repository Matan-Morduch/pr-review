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

const addBug = (id: string) => {
  const world = JSON.parse(readFileSync(path.join(root, 'world.json'), 'utf8')) as World
  const base = world.tickets.find((ticket) => ticket.id === 'ANCR-9112') ?? world.tickets[0]
  writeFileSync(path.join(root, 'world.json'), JSON.stringify({ ...world, tickets: [...world.tickets, { ...base, id, title: 'It broke again', parent: 'ANCR-7001', state: 'Triage', labels: ['Bug'], createdAt: new Date().toISOString() }] }))
}
const server = async () => {
  const [{ answerReopen, lookForReopened }, { readReopened }, { events }, { shownHub }] = await Promise.all([import('../../server/reopen.ts'), import('../../server/reopenStore.ts'), import('../../server/events.ts'), import('../../server/hub.ts')])
  return {
    answerReopen,
    lookForReopened,
    entry: async (by: string) => (await readReopened()).entries.find((entry) => entry.by === by),
    isBack: async () => (await shownHub()).projects.find((project) => project.ticket === 'ANCR-7001')?.reopened === true,
    noted: async (type: string) => (await events.all()).filter((event) => event.type === type).length,
  }
}

it('a bug on a closed feature waits for your answer, and Ignore leaves the feature closed', { timeout: 60_000 }, async () => {
  addBug('ANCR-9998')
  const { answerReopen, lookForReopened, entry, isBack, noted } = await server()
  await lookForReopened()
  expect(await entry('ANCR-9998')).toMatchObject({ ticket: 'ANCR-7001', waits: true })
  expect([await isBack(), await noted('item.reopened')]).toEqual([false, 0])
  await answerReopen({ ticket: 'ANCR-7001', by: ['ANCR-9998'], answer: 'ignore' })
  await lookForReopened()
  expect(await entry('ANCR-9998')).toMatchObject({ ignored: true })
  expect(await isBack()).toBe(false)
  await vi.waitFor(async () => expect(await noted('item.reopen-ignored')).toBe(1))
})

it('Reopen brings it back; one that could not be brought back still asks', { timeout: 60_000 }, async () => {
  addBug('ANCR-9999')
  const { answerReopen, lookForReopened, entry, isBack, noted } = await server()
  await lookForReopened()
  const answer = { ticket: 'ANCR-7001', by: ['ANCR-9999'], answer: 'reopen' }
  // A folder in the place of the temporary file: the marks cannot be written, as on a full disk.
  mkdirSync(file('items.json.tmp'))
  await expect(answerReopen(answer)).rejects.toThrow()
  expect(await entry('ANCR-9999')).toMatchObject({ waits: true })
  rmSync(file('items.json.tmp'), { recursive: true })
  await answerReopen(answer)
  await answerReopen(answer)
  expect((await entry('ANCR-9999'))?.waits).toBeUndefined()
  expect(await isBack()).toBe(true)
  await vi.waitFor(async () => expect(await noted('item.reopened')).toBe(1))
})

it('refuses an answer it does not know', async () => {
  const { answerReopen } = await server()
  await expect(answerReopen({ ticket: 'ANCR-7001', by: [], answer: 'yes' })).rejects.toThrow('Reopen or Ignore')
})
