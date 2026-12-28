import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flagStates, openInProduction, productionKey, saveProductionKey } from './production.ts'
import { type FakeProduction, productionAnswer } from './sandbox/production.ts'

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
const keyOf = (exp?: number) => `${b64({ alg: 'x' })}.${b64({ email: 'sam@example.com', ...(exp ? { exp } : {}) })}.sig`
const KEY = keyOf()
const FLAG = { id: 'ff-1', key: 'NEW_THING', name: 'New', status: 'closed', scope: 'MGMT', owner: 'kim@example.com', createdOn: 5, businessOverrides: [{ businessId: 'b1', value: true }, { businessId: 'b2', value: false }] }

let home: string
let asked: { method: string; url: URL; cookie: string | null; body: Record<string, unknown> }[]
let losesAnswer: boolean
const world = (next: FakeProduction) => writeFileSync(path.join(home, 'production.json'), JSON.stringify(next))
const flags = () => (JSON.parse(readFileSync(path.join(home, 'production.json'), 'utf8')) as FakeProduction).flags
const saved = () => path.join(home, '.pr-review', 'production-backoffice.json')
const writes = () => asked.filter(({ method }) => method !== 'GET')

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'production-'))
  asked = []
  losesAnswer = false
  vi.stubEnv('HOME', home)
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const one = { method: init.method ?? 'GET', url: new URL(input), cookie: new Headers(init.headers).get('cookie'), body: init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {} }
    asked.push(one)
    const { status, body } = productionAnswer(home, one.method, one.url, one.cookie, one.body)
    if (losesAnswer && one.method === 'POST') throw new Error('socket hang up')
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  })
  world({ flags: [FLAG] })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  rmSync(home, { recursive: true, force: true })
})

it('saves the key for its owner only, and never gives it back', async () => {
  const view = await saveProductionKey({ key: `BoAuthToken=${KEY};` })
  expect(view).toEqual({ saved: true, email: 'sam@example.com', until: null, expired: false })
  expect(statSync(saved()).mode & 0o777).toBe(0o600)
  expect(JSON.stringify(await productionKey())).not.toContain(KEY)
  expect(writes()).toEqual([])
})
it('does not save a key that production refuses, that ended, or that is no key', async () => {
  world({ flags: [], signedOut: true })
  await expect(saveProductionKey({ key: KEY })).rejects.toThrow('refused the key')
  await expect(saveProductionKey({ key: keyOf(5) })).rejects.toThrow('ended already')
  await expect(saveProductionKey({ key: 'hello' })).rejects.toThrow('not a Backoffice key')
  expect(existsSync(saved())).toBe(false)
})
it('removes the key', async () => {
  await saveProductionKey({ key: KEY })
  expect(await saveProductionKey({ key: '' })).toMatchObject({ saved: false })
  expect(existsSync(saved())).toBe(false)
})
it('says how each flag is, and only reads', async () => {
  await saveProductionKey({ key: KEY })
  expect(await flagStates(['NEW_THING', 'OTHER_THING'])).toEqual({ flags: [{ key: 'NEW_THING', state: 'closed', closedFor: 1, openFor: 1 }, { key: 'OTHER_THING', state: 'missing', closedFor: 0, openFor: 0 }], problem: null })
  expect(writes()).toEqual([])
})
it('without a key says so and asks production nothing', async () => {
  const { flags: found, problem } = await flagStates(['NEW_THING'])
  expect(found[0].state).toBe('unknown')
  expect(problem).toContain('No production key')
  await expect(openInProduction('NEW_THING')).rejects.toThrow('No production key')
  expect(asked).toEqual([])
})
it('opens one flag, keeps everything else of it, and goes only to production Backoffice', async () => {
  await saveProductionKey({ key: KEY })
  expect(await openInProduction('NEW_THING')).toBe('open, but still closed for 1 business')
  expect(flags()).toEqual([{ ...FLAG, status: 'open', updatedBy: 'sam@example.com' }])
  expect(writes()).toHaveLength(1)
  expect(new Set(asked.map(({ url }) => url.origin))).toEqual(new Set(['https://boapi.app.sayanchor.com']))
})
it('leaves an open flag alone', async () => {
  world({ flags: [{ ...FLAG, status: 'open' }] })
  await saveProductionKey({ key: KEY })
  expect(await openInProduction('NEW_THING')).toBe('was open already')
  expect(writes()).toEqual([])
})
it('refuses a flag that is not there, was deleted, or is no flag name', async () => {
  world({ flags: [{ ...FLAG, status: 'deleted' }] })
  await saveProductionKey({ key: KEY })
  for (const name of ['NEW_THING', 'OTHER_THING']) await expect(openInProduction(name)).rejects.toThrow('not in production Backoffice')
  await expect(openInProduction('../x')).rejects.toThrow('not the name of a flag')
  expect(writes()).toEqual([])
})
it('says why when Backoffice refuses the change', async () => {
  world({ flags: [FLAG], refuse: 'OWNER_IS_INVALID' })
  await saveProductionKey({ key: KEY })
  await expect(openInProduction('NEW_THING')).rejects.toThrow('OWNER_IS_INVALID')
})
it('believes what production says after a lost answer, and does not ask twice', async () => {
  await saveProductionKey({ key: KEY })
  losesAnswer = true
  expect(await openInProduction('NEW_THING')).toContain('open')
  expect(writes()).toHaveLength(1)
})
