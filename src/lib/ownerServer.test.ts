import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { ownerName, setOwner } from './owner'

const dir = mkdtempSync(path.join(tmpdir(), 'owner-'))
vi.stubEnv('PR_REVIEW_DATA_DIR', dir)
const { loadOwner } = await import('../../server/owner.ts')
const { changeConfig } = await import('../../server/config.ts')

const file = path.join(dir, 'config.json')
const save = (config: unknown) => writeFileSync(file, JSON.stringify(config))
const saved = () => JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
const github = async () => ({ login: 'dana-l', name: 'Dana Levi', email: 'x@y.z' })
const signedOut = async () => Promise.reject(new Error('gh: not logged in'))

beforeEach(() => {
  rmSync(file, { force: true })
  setOwner({})
})
afterAll(() => {
  rmSync(dir, { recursive: true })
  vi.unstubAllEnvs()
})

it('an old config without an owner gets one from GitHub and keeps the rest', async () => {
  save({ linearApiKey: 'made-up' })
  expect(await loadOwner(github)).toEqual({ name: 'Dana', fullName: 'Dana Levi', login: 'dana-l' })
  expect(saved()).toEqual({ linearApiKey: 'made-up', owner: { name: 'Dana', fullName: 'Dana Levi', login: 'dana-l' } })
  expect(ownerName()).toBe('Dana')
  expect(statSync(file).mode & 0o777).toBe(0o600)
})

it('asks GitHub no more once it knows the login', async () => {
  save({ owner: { name: 'Dee', login: 'dana-l' } })
  expect(await loadOwner(() => Promise.reject(new Error('asked')))).toEqual({ name: 'Dee', login: 'dana-l' })
  expect(ownerName()).toBe('Dee')
})

it('a name you chose wins over the one on GitHub', async () => {
  save({ owner: { name: 'Dee' } })
  expect(await loadOwner(github)).toEqual({ name: 'Dee', fullName: 'Dana Levi', login: 'dana-l' })
})

it('says the owner while gh is not signed in, writes nothing, and has the name at the next look', async () => {
  expect(await loadOwner(signedOut)).toEqual({})
  expect(ownerName()).toBe('the owner')
  expect(() => statSync(file)).toThrow()
  await loadOwner(github)
  expect(ownerName()).toBe('Dana')
})

it('uses the login when the GitHub profile has no name', async () => {
  await loadOwner(async () => ({ login: 'dana-l', name: null }))
  expect(ownerName()).toBe('dana-l')
})

it('two changes of the config at once both stay', async () => {
  await Promise.all([loadOwner(github), changeConfig((config) => ({ ...config, linearApiKey: 'made-up' }))])
  expect(saved()).toMatchObject({ linearApiKey: 'made-up', owner: { login: 'dana-l' } })
})
