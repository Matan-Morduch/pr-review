import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let folder: string
let now = 0
const clock = () => now
const kept = async (shape: string) => (await import('../../server/keptReading.ts')).keptIn<string>('some-kept', { shape, forMs: 1000, saveEveryMs: 500 }, clock)

beforeEach(() => {
  now = 0
  folder = mkdtempSync(path.join(tmpdir(), 'kept-'))
  vi.stubEnv('PR_REVIEW_DATA_DIR', folder)
  vi.resetModules()
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(folder, { recursive: true, force: true })
})

it('gives back what was read last, until it is too old or something else is asked for', async () => {
  expect(await (await kept('a')).read()).toBeNull()
  await (await kept('a')).save('one')
  expect(await (await kept('a')).read()).toBe('one')
  expect(await (await kept('b')).read()).toBeNull()
  now = 1000
  expect(await (await kept('a')).read()).toBeNull()
})

it('writes once in a while, and a broken file is nothing', async () => {
  const store = await kept('a')
  await store.save('one')
  await store.save('two')
  expect(readFileSync(path.join(folder, 'some-kept.json'), 'utf8')).toContain('one')
  now = 500
  await store.save('two')
  expect(await store.read()).toBe('two')
  writeFileSync(path.join(folder, 'some-kept.json'), '{')
  expect(await (await kept('a')).read()).toBeNull()
})
