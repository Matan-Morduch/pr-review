import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readStored } from './model'

const dataDir = mkdtempSync(path.join(tmpdir(), 'settings-data-'))
const file = path.join(dataDir, 'settings.json')
let server: typeof import('../../../server/settings.ts')

beforeAll(async () => {
  vi.stubEnv('PR_REVIEW_DATA_DIR', dataDir)
  server = await import('../../../server/settings.ts')
})
beforeEach(() => writeFileSync(file, '{}'))

describe('settings on the server', () => {
  it('starts with safe values and nothing imported', async () => {
    expect(await server.loadSettings()).toMatchObject({ version: 1, revision: 0, importedAt: null, values: { typesFirst: false, macNotifications: true, quietHours: { from: '20:00', to: '08:00' }, review: { foldProven: true } } })
  })
  it('keeps what an older tab does not send', async () => {
    await server.saveSettings({ revision: 0, values: { review: { foldProven: false, neverFold: [] } } })
    const saved = await server.saveSettings({ revision: 1, values: { typesFirst: true } })
    expect(saved).toMatchObject({ revision: 2, values: { typesFirst: true, review: { foldProven: false, neverFold: [] } } })
    expect(readStored(JSON.parse(readFileSync(file, 'utf8')))).toEqual(saved)
    expect(await server.reviewSettings()).toEqual({ foldProven: false, neverFold: [] })
  })
  it('refuses old revisions and broken values, and keeps the file', async () => {
    const both = await Promise.allSettled([server.saveSettings({ revision: 0, values: {} }), server.saveSettings({ revision: 0, values: {} })])
    expect(both.map((one) => one.status)).toEqual(['fulfilled', 'rejected'])
    await expect(server.saveSettings({ revision: 1, values: { quietHours: { on: true, from: '8pm', to: '08:00', zone: 'UTC' } } })).rejects.toThrow('Quiet hours')
    await expect(server.saveSettings({ revision: 1, values: { drillKey: 'meta', usesKey: 'meta' } })).rejects.toThrow('clicks')
    await expect(server.saveSettings({ revision: 1, values: { review: { foldProven: true, neverFold: [{ name: 'x', paths: [] }] } } })).rejects.toThrow('never-fold')
    expect((await server.loadSettings()).revision).toBe(1)
  })
  it('drops shortcuts it does not know', async () => {
    const saved = await server.saveSettings({ revision: 0, values: { shortcuts: { nextStep: null, longGone: null } } })
    expect(saved.values.shortcuts).toEqual({ nextStep: null })
  })
})
